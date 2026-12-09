import { handleApi } from "./agent/http";
import { handleMcp } from "./agent/mcp";
import type { ToolContext } from "./agent/tools";
import { type Config, parseConfig, type RawConfig } from "./config";
import { decodeBmp4 } from "./device/bmp";
import { encodePreviewPng } from "./device/png";
import { sleepSecondsUntilNextWake } from "./device/schedule";
import { parseTelemetry, type Telemetry } from "./device/telemetry";
import { type FrameMeta, KEYS, type PipelineContext, refresh, renderDashboard } from "./pipeline";
import { getJson, putJson } from "./store";
import { workerAssets } from "./worker/assets";
import { checkAuth, checkBearer } from "./worker/auth";
import { type BoardStateObject, DurableStateStore } from "./worker/board-do";
import { KvStore } from "./worker/kv-store";

export { BoardStateObject } from "./worker/board-do";

export interface Env extends RawConfig {
  FRAME_KV: KVNamespace;
  BOARD: DurableObjectNamespace<BoardStateObject>;
}

type Context = PipelineContext & { config: Config; state: DurableStateStore };

function context(env: Env, now = new Date()): Context {
  return {
    config: parseConfig(env),
    now,
    store: new KvStore(env.FRAME_KV),
    fetch: (...a) => fetch(...a),
    assets: workerAssets,
    state: new DurableStateStore(env.BOARD),
  };
}

function toolContext(c: Context): ToolContext {
  return {
    config: c.config,
    now: c.now,
    state: c.state,
    refresh: async () => {
      const r = await refresh(c);
      return { changed: r.changed, problems: r.problems };
    },
    tryLayout: async (layout) => {
      try {
        return (await renderDashboard(c, { layout })).layoutProblems;
      } catch (e) {
        return [e instanceof Error ? e.message : String(e)];
      }
    },
  };
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;

    if (route === "GET /" || route === "HEAD /") {
      return new Response(
        "e-paper frame backend. For the frame: /frame.bmp /preview.png /status (Basic auth). For agents: /api /mcp (bearer token).\n",
      );
    }
    if (route === "GET /favicon.ico") return new Response(null, { status: 404 });

    const c = context(env);
    if (url.pathname === "/mcp" || url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const refused = checkBearer(request, c.config);
      if (refused) return refused;
      return url.pathname === "/mcp" ? handleMcp(request, () => toolContext(c)) : handleApi(request, url, () => toolContext(c));
    }
    const denied = checkAuth(request, c.config);
    if (denied) return denied;

    switch (route) {
      case "GET /frame.bmp":
      case "HEAD /frame.bmp":
        return frame(request, c, ctx);
      case "GET /preview.png":
        return preview(url, c);
      case "GET /status":
        return status(c);
      case "POST /refresh": {
        const r = await refresh(c);
        return Response.json({ etag: r.etag, changed: r.changed, renderMs: r.renderMs, sources: r.sources });
      }
      default:
        return new Response("Not found\n", { status: 404 });
    }
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      refresh(context(env)).then((r) =>
        console.log(JSON.stringify({ event: "refresh", etag: r.etag, changed: r.changed, renderMs: r.renderMs, sources: r.sources })),
      ),
    );
  },
} satisfies ExportedHandler<Env>;

/** The endpoint the frame polls. Serves the pre-rendered image; renders only if nothing is stored yet. */
async function frame(request: Request, c: PipelineContext, ctx: ExecutionContext): Promise<Response> {
  const telemetry = parseTelemetry(request.headers, c.now);
  if (telemetry) {
    console.log(JSON.stringify({ event: "frame-wake", ...telemetry }));
    ctx.waitUntil(putJson(c.store, KEYS.telemetry, telemetry));
  }

  let stored = await c.store.getBytes<FrameMeta>(KEYS.frame);
  if (!stored?.metadata) {
    const r = await refresh(c);
    stored = { value: r.bmp, metadata: { etag: r.etag, renderedAt: r.renderedAt } };
  }
  const { etag } = stored.metadata!;
  const headers = new Headers({
    ETag: etag,
    "Cache-Control": "no-store",
    "X-OpenPaper-Sleep-Seconds": String(sleepSecondsUntilNextWake(c.now, c.config.wakeTimes, c.config.timezone)),
  });
  if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
  headers.set("Content-Type", "image/bmp");
  headers.set("Content-Length", String(stored.value.byteLength));
  return new Response(request.method === "HEAD" ? null : stored.value, { headers });
}

async function preview(url: URL, c: PipelineContext): Promise<Response> {
  let bmp: Uint8Array | undefined;
  if (url.searchParams.has("fresh")) bmp = (await refresh(c)).bmp;
  else bmp = (await c.store.getBytes(KEYS.frame))?.value ?? (await refresh(c)).bmp;
  const { codes, width, height } = decodeBmp4(bmp);
  const style = url.searchParams.get("style") === "device" ? "device" : "panel";
  return new Response(await encodePreviewPng(codes, width, height, style), {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
  });
}

async function status(c: Context): Promise<Response> {
  const { config } = c;
  const board = await c.state.get();
  return Response.json({
    now: c.now.toISOString(),
    render: await getJson(c.store, KEYS.status),
    device: await getJson<Telemetry>(c.store, KEYS.telemetry),
    nextWakeInSeconds: sleepSecondsUntilNextWake(c.now, config.wakeTimes, config.timezone),
    config: {
      timezone: config.timezone,
      locale: config.locale,
      location: config.location,
      wakeTimes: config.wakeTimes,
      calendars: config.calendars.map((cal) => ({ name: cal.name, color: cal.color, host: new URL(cal.url).host })),
      calendarDays: config.calendarDays,
      metUserAgentSet: Boolean(config.metUserAgent),
      electricityArea: config.electricityArea,
      agentApi: config.apiToken ? "on" : "off (set API_TOKEN)",
      problems: config.problems,
    },
    board: {
      rev: board.rev,
      notes: board.notes.length,
      lists: Object.fromEntries(Object.entries(board.lists).map(([name, l]) => [name, l.items.length])),
      meals: Object.keys(board.meals).length,
      countdowns: board.countdowns.length,
      customLayout: board.layout !== undefined,
    },
  });
}
