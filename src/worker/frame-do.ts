import { DurableObject } from "cloudflare:workers";
import { type Access, parseAccess, type RawAccess } from "../access";
import { handleApi } from "../agent/http";
import { handleMcp } from "../agent/mcp";
import type { ToolContext } from "../agent/tools";
import { type Config, configFor } from "../config";
import { decodeBmp4 } from "../device/bmp";
import { etagFor, fromPanel } from "../device/orientation";
import { encodePreviewPng } from "../device/png";
import { sleepSecondsUntilNextWake } from "../device/schedule";
import { pixelsOf } from "../device/spec";
import { parseTelemetry, type Telemetry } from "../device/telemetry";
import { type EditorContext, handleEditor } from "../editor/http";
import { type Frame, frameIn, framesOf, labelOf, newFrame, settingsFor, wakesOf } from "../frames";
import { sha256 } from "../hash";
import {
  boardsInUse,
  currentBoard,
  type FrameMeta,
  framesInUse,
  identify,
  keysOf,
  type PipelineContext,
  previewLayout,
  type RenderStatus,
  refresh,
  renderDashboard,
} from "../pipeline";
import { StateError } from "../state/state";
import { getJson, putJson } from "../store";
import { withTimeout } from "../time";
import { workerAssets } from "./assets";
import { passwordUsed, userOf } from "./auth";
import { DurableStateStore, DurableStore } from "./do-store";
import { migration } from "./migrate";

export interface Env extends RawAccess {
  /** The editor's page, script and styles (built from editor/). */
  ASSETS: Fetcher;
  FRAME: DurableObjectNamespace<FrameObject>;
  VERSION: WorkerVersionMetadata;
}

/** How long the frame is kept waiting for a picture from another layout. */
const TURN_MS = 7000;

type Context = PipelineContext & { config: Config; access: Access; state: DurableStateStore };

/**
 * The whole application: rendering, the stored images (one for each frame),
 * caches, the content and the frames. There is one instance per deployment.
 *
 * It is a Durable Object because of the CPU limit. On the Free plan a Worker
 * request or cron run gets 10 ms, a Durable Object request 30 s, and a render
 * takes tens to hundreds of ms. src/index.ts has checked the credentials
 * before anything arrives here.
 */
export class FrameObject extends DurableObject<Env> {
  private refreshing: Promise<unknown> = Promise.resolve();
  private store = new DurableStore(this.ctx.storage.kv);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const writes = await migration(ctx.storage.kv, env as unknown as Record<string, unknown>);
      ctx.storage.transactionSync(() => {
        for (const [key, value] of writes) ctx.storage.kv.put(key, value);
      });
    });
  }

  /** How things are now. Made anew for every piece of work, since the content can be changed at any time. */
  private context(now = new Date()): Context {
    const state = new DurableStateStore(this.ctx.storage.kv);
    const access = parseAccess(this.env);
    return {
      config: configFor(state.read().settings, this.env as unknown as Config["secrets"], access.problems),
      access,
      now,
      store: this.store,
      fetch: (...a) => fetch(...a),
      assets: workerAssets,
      state,
      build: this.env.VERSION.id,
    };
  }

  /** One at a time, so a slow refresh cannot store an older picture over a newer one. */
  private refresh(frame: string, { force, reuseMs }: { force?: boolean; reuseMs?: number } = {}): Promise<RenderStatus> {
    const run = this.refreshing.then(() => refresh({ ...this.context(), frame, reuseMs }, { force }));
    this.refreshing = run.catch(() => {});
    return run;
  }

  /** Every frame in use. The first one loads the data, and the next takes what is a moment old. */
  private async refreshAll({ force }: { force?: boolean } = {}): Promise<[string, RenderStatus][]> {
    const done: [string, RenderStatus][] = [];
    for (const frame of await framesInUse(this.context())) {
      done.push([frame, await this.refresh(frame, { force, reuseMs: done.length > 0 ? 60_000 : undefined })]);
    }
    return done;
  }

  /** The cron trigger. */
  async tick(): Promise<void> {
    this.store.sweep();
    for (const [frame, { etag, changed, drawn, renderMs, sources }] of await this.refreshAll()) {
      console.log(JSON.stringify({ event: "refresh", frame, etag, changed, drawn, renderMs, sources }));
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const c = this.context();
    if (url.pathname === "/mcp") return handleMcp(request, () => this.toolContext(c));
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return handleApi(request, url, () => this.toolContext(c));

    if (url.pathname.startsWith("/editor/api/")) return handleEditor(request, url, this.editorContext(c));

    switch (`${request.method} ${url.pathname}`) {
      case "GET /frame.bmp":
      case "HEAD /frame.bmp":
        return this.frame(request, c);
      case "GET /settings.json":
        return this.settingsFile(request, c);
      case "GET /preview.png":
        return this.preview(url, c);
      case "GET /status":
        return status(c);
      case "POST /refresh": {
        const done = await this.refreshAll({ force: true });
        const frames = done.map(([frame, { etag, changed, renderMs, sources }]) => [frame, { etag, changed, renderMs, sources }]);
        return Response.json({ frames: Object.fromEntries(frames) });
      }
      default:
        return new Response("Not found\n", { status: 404 });
    }
  }

  private toolContext(c: Context): ToolContext {
    const context = () => this.context(c.now);
    return {
      // A tool can change what this comes from.
      get config() {
        return context().config;
      },
      now: c.now,
      state: c.state,
      boards: () => boardsInUse(c),
      refresh: async () => {
        const done = (await this.refreshAll()).map(([, r]) => r);
        return { changed: done.some((r) => r.changed), problems: [...new Set(done.flatMap((r) => r.problems))] };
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

  private editorContext(c: Context): EditorContext {
    // Not spread, which would settle the config there and then.
    return Object.assign(this.toolContext(c), {
      store: c.store,
      fetch: c.fetch,
      preview: async (layout: unknown, photo: boolean, frame?: string) => {
        const { codes, width, height, cover } = await previewLayout({ ...c, frame, reuseMs: 30 * 60_000 }, layout, photo);
        return encodePreviewPng(codes, width, height, "panel", cover);
      },
    });
  }

  /** The stored image for a frame. Renders only if there is none yet, from what is already known where possible: the frame may be waiting. */
  private async image(frame: string): Promise<{ value: Uint8Array; metadata: FrameMeta }> {
    const key = keysOf(frame).image;
    let stored = await this.store.getBytes<FrameMeta>(key);
    if (!stored?.metadata) {
      await this.refresh(frame, { force: true, reuseMs: 60 * 60_000 });
      stored = await this.store.getBytes<FrameMeta>(key);
    }
    if (!stored?.metadata) throw new Error("no image after a refresh");
    return { value: stored.value, metadata: stored.metadata };
  }

  /**
   * The image for how the frame stands, and for this part of the day. When
   * another layout was drawn last, this one is drawn while the frame waits,
   * from what is already known where possible: the frame gives up after 10 seconds.
   */
  private async standing(c: Context, frame: string) {
    const stored = await this.image(frame);
    const drawn = await getJson<RenderStatus>(c.store, keysOf(frame).status);
    // What an earlier version stored does not say which layout it was.
    if (drawn?.layout?.id === (await currentBoard({ ...c, frame })).layout) return stored;
    try {
      await withTimeout(this.refresh(frame, { reuseMs: 60 * 60_000 }), TURN_MS);
      return await this.image(frame);
    } catch (e) {
      // A picture on its side is better than an error message on the wall.
      console.error(`could not turn the image: ${e instanceof Error ? e.message : e}`);
      return stored;
    }
  }

  /** The frame that is calling, by its user name. One that is new gets a place of its own; when there is room for no more, it sees what another sees. */
  private async caller(request: Request, c: Context, telemetry: Telemetry | undefined): Promise<string> {
    const user = userOf(request);
    if (!telemetry) return frameIn(framesOf(c.state.read().frames), user) ? user : (await framesInUse(c))[0];
    try {
      return await identify(c, user, telemetry);
    } catch (e) {
      if (!(e instanceof StateError)) throw e;
      console.error(`a frame could not be added: ${e.message}`);
      return (await framesInUse(c))[0];
    }
  }

  /** The endpoint the frame polls. Each frame gets the image that is made for it. */
  private async frame(request: Request, c: Context): Promise<Response> {
    const telemetry = parseTelemetry(request.headers, c.now);
    const frame = await this.caller(request, c, telemetry);
    if (telemetry) {
      if (c.access.auth?.newPassword) telemetry.password = passwordUsed(request, c.access);
      console.log(JSON.stringify({ event: "frame-wake", frame, ...telemetry }));
      await putJson(c.store, keysOf(frame).telemetry, telemetry);
    }
    const { value, metadata } = await this.standing(c, frame);
    const own = frameOf(c, frame);
    const { way } = await currentBoard({ ...c, frame });
    const etag = etagFor(metadata.etag, own.autoRotation === false ? undefined : telemetry?.orientation);
    const headers = new Headers({
      ETag: etag,
      "Cache-Control": "no-store",
      "X-OpenPaper-Sleep-Seconds": String(sleepSecondsUntilNextWake(c.now, wakesOf(own, way), c.config.timezone)),
    });
    if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
    headers.set("Content-Type", "image/bmp");
    headers.set("Content-Length", String(value.byteLength));
    return new Response(request.method === "HEAD" ? null : value, { headers });
  }

  /**
   * What the frame reads before every image. The answer is the same until a
   * setting changes, so an ETag lets the frame skip it.
   */
  private async settingsFile(request: Request, c: Context): Promise<Response> {
    // Only the frame sends telemetry headers, so a look from a browser does not count.
    const telemetry = parseTelemetry(request.headers, c.now);
    const frame = await this.caller(request, c, telemetry);
    if (telemetry) await putJson(c.store, keysOf(frame).settingsRead, { at: c.now.toISOString() });
    const body = new TextEncoder().encode(`${JSON.stringify(settingsFor(frameOf(c, frame), c.access.auth?.newPassword))}\n`);
    const etag = `"${await sha256(body)}"`;
    const headers = { ETag: etag, "Cache-Control": "no-store" };
    if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
    return new Response(body, { headers: { ...headers, "Content-Type": "application/json", "Content-Length": String(body.byteLength) } });
  }

  private async preview(url: URL, c: Context): Promise<Response> {
    const frames = framesOf(c.state.read().frames);
    const frame = url.searchParams.get("frame") ?? (await framesInUse(c))[0];
    const model = frameIn(frames, frame)?.model;
    if (!model) return new Response(`frame is one of ${Object.keys(frames).join(", ")}\n`, { status: 400 });
    if (url.searchParams.has("fresh")) await this.refresh(frame, { force: true });
    const { value, metadata } = await this.image(frame);
    const board = { frame: model, orientation: metadata.orientation };
    const { width, height } = pixelsOf(board);
    const codes = fromPanel(decodeBmp4(value).codes, board);
    const style = url.searchParams.get("style") === "device" ? "device" : "panel";
    return new Response(await encodePreviewPng(codes, width, height, style), {
      headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
    });
  }
}

/** What is set for a frame. */
const frameOf = (c: Context, name: string): Frame => frameIn(framesOf(c.state.read().frames), name) ?? newFrame("L");

async function status(c: Context): Promise<Response> {
  const { config, access } = c;
  const board = c.state.read();
  const frames = (await boardsInUse(c)).map(async ({ name, way, layout }) => {
    const keys = keysOf(name);
    const own = frameOf(c, name);
    return [
      name,
      {
        label: labelOf(name, own),
        model: own.model,
        stands: way,
        shows: layout,
        plan: own.shows,
        wakeTimes: wakesOf(own, way),
        nextWakeInSeconds: sleepSecondsUntilNextWake(c.now, wakesOf(own, way), config.timezone),
        render: await getJson(c.store, keys.status),
        device: await getJson<Telemetry>(c.store, keys.telemetry),
        settingsLastRead: (await getJson<{ at: string }>(c.store, keys.settingsRead))?.at ?? null,
        // Names only: the file can hold a password.
        settingsFile: { changes: Object.keys(settingsFor(own, access.auth?.newPassword)) },
      },
    ];
  });
  return Response.json({
    now: c.now.toISOString(),
    frames: Object.fromEntries(await Promise.all(frames)),
    config: {
      timezone: config.timezone,
      locale: config.locale,
      location: config.location,
      calendars: config.calendars.map((cal) => ({ name: cal.name, color: cal.color, host: new URL(cal.url).host })),
      calendarDays: config.calendarDays,
      editor: access.editorPassword ? "on" : "off (set EDITOR_PASSWORD)",
      agentApi: access.apiToken ? "on" : "off (set API_TOKEN)",
      problems: config.problems,
    },
    board: {
      rev: board.rev,
      notes: board.notes.length,
      lists: Object.fromEntries(Object.entries(board.lists).map(([name, l]) => [name, l.items.length])),
      meals: Object.keys(board.meals).length,
      countdowns: board.countdowns.length,
      layouts: Object.keys(board.layouts),
    },
  });
}
