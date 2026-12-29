import type { Config } from "./config";
import { encodeBmp4 } from "./device/bmp";
import { Color, HEIGHT, WIDTH } from "./device/spec";
import type { Telemetry } from "./device/telemetry";
import { resolveLayout } from "./layout/default";
import { place } from "./layout/engine";
import { buildContext } from "./render/context";
import { Dashboard } from "./render/dashboard";
import { strings } from "./render/i18n";
import { type RenderAssets, rasterize, renderSvg } from "./render/renderer";
import { collect, type SourceKey, type SourceState, sources } from "./sources/index";
import { emptyState, type StateStore } from "./state/state";
import { getJson, putJson, type Store } from "./store";
import { localParts } from "./time";

export const KEYS = {
  frame: "frame:bmp",
  status: "frame:status",
  telemetry: "device:telemetry",
  settingsRead: "device:settings",
} as const;

export interface FrameMeta {
  etag: string;
  renderedAt: string;
}

export interface RenderStatus extends FrameMeta {
  renderMs: number;
  /** The image differs from the one before. */
  changed: boolean;
  /** Pixels were drawn. False: nothing on the board had changed, so there was no need. */
  drawn: boolean;
  /** Identifies what the stored image was drawn from. */
  drawnFrom: string;
  sources: Record<SourceKey, SourceState>;
  problems: string[];
  /** Name of the layout drawn, and whether it was set through the API. */
  layout?: { name?: string; custom: boolean };
}

export interface PipelineContext {
  config: Config;
  now: Date;
  store: Store;
  fetch: typeof fetch;
  assets: RenderAssets;
  /** What agents have put on the board. Omitted: nothing. */
  state?: StateStore;
  /** Which version of the code is running. A new one draws again even when the board has not changed. */
  build?: string;
}

export interface RenderOptions {
  /** Draw this layout instead of the stored or bundled one (for trying a layout out). */
  layout?: unknown;
}

/** Fetch all sources and lay the board out as SVG. This is the cheap part of a render. */
async function compose(ctx: PipelineContext, options: RenderOptions = {}) {
  const { config } = ctx;
  const t = strings(config.locale);
  const [telemetry, state, collected] = await Promise.all([
    getJson<Telemetry>(ctx.store, KEYS.telemetry),
    ctx.state?.get() ?? emptyState(),
    collect(ctx),
  ]);
  const { data, status } = collected;
  const resolved = resolveLayout(options.layout ?? state.layout);
  const layoutProblems = [...resolved.problems, ...place(resolved.layout).problems];

  const lowBattery =
    telemetry?.batteryMv !== undefined && !telemetry.usb && telemetry.batteryMv > 0 && telemetry.batteryMv < config.lowBatteryMv;
  const volts = new Intl.NumberFormat(config.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const notices = [
    ...(lowBattery ? [{ text: `${t.lowBattery} (${volts.format(telemetry!.batteryMv! / 1000)} V)`, color: Color.red }] : []),
    ...[
      ...buildNotices(status, config),
      ...(data.calendar?.data.warnings ?? []),
      ...layoutProblems.map((p) => `${t.layoutProblem}: ${p}`),
    ].map((text) => ({ text })),
  ];
  const rc = buildContext({ now: ctx.now, config, layout: resolved.layout, data, state, telemetry: telemetry ?? undefined });
  return {
    svg: await renderSvg(Dashboard({ ctx: rc, notices }), ctx.assets),
    sources: status,
    layout: { name: resolved.layout.name, custom: resolved.custom },
    layoutProblems,
  };
}

/** Turn the SVG into the image the frame takes. This is the expensive part. */
async function draw(svg: string, assets: RenderAssets) {
  const codes = await rasterize(svg, assets);
  const bmp = encodeBmp4(codes, WIDTH, HEIGHT);
  return { codes, bmp, etag: `"${await sha256(bmp)}"` };
}

/** Fetch all sources and render the dashboard. Pure apart from source caches in `store`. */
export async function renderDashboard(ctx: PipelineContext, options: RenderOptions = {}) {
  const started = Date.now();
  const { svg, ...rest } = await compose(ctx, options);
  return { svg, ...(await draw(svg, ctx.assets)), ...rest, renderMs: Date.now() - started };
}

/**
 * Bring the stored image up to date. The SVG says everything about the picture,
 * so when it is the same as last time the stored image already is the right one
 * and no pixels are drawn. `force` draws regardless.
 */
export async function refresh(ctx: PipelineContext, options: { force?: boolean } = {}): Promise<RenderStatus> {
  const started = Date.now();
  const board = await compose(ctx);
  const previous = await getJson<RenderStatus>(ctx.store, KEYS.status);
  const drawnFrom = await sha256(new TextEncoder().encode(`${ctx.build ?? ""}\n${board.svg}`));

  const drawn = options.force || previous?.drawnFrom !== drawnFrom ? await draw(board.svg, ctx.assets) : undefined;
  const etag = drawn?.etag ?? previous!.etag;
  const changed = previous?.etag !== etag;
  const renderedAt = changed || !previous ? ctx.now.toISOString() : previous.renderedAt;
  if (drawn && (changed || options.force)) {
    await ctx.store.put(KEYS.frame, drawn.bmp, { metadata: { etag, renderedAt } satisfies FrameMeta });
  }
  const status: RenderStatus = {
    etag,
    renderedAt,
    renderMs: Date.now() - started,
    changed,
    drawn: drawn !== undefined,
    drawnFrom,
    sources: board.sources,
    problems: [...ctx.config.problems, ...board.layoutProblems.map((p) => `layout: ${p}`)],
    layout: board.layout,
  };
  await putJson(ctx.store, KEYS.status, { ...status, checkedAt: ctx.now.toISOString() });
  return status;
}

function buildNotices(status: Record<SourceKey, SourceState>, config: Config): string[] {
  const t = strings(config.locale);
  const label: Record<SourceKey, string> = { weather: t.weather, calendar: t.calendar, almanac: t.almanac, electricity: t.electricity };
  const out: string[] = [];
  for (const [key, s] of Object.entries(status) as [SourceKey, SourceState][]) {
    const name = label[key] ?? key;
    // Extras stay quiet on the image: their widgets have an empty state, and /status has the error.
    if (sources[key].optional) continue;
    if (s.state === "failed") out.push(`${name} ${t.unavailable}`);
    else if (s.state === "stale") {
      const p = localParts(new Date(s.loadedAt), config.timezone);
      out.push(`${name}: ${t.stale} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`);
    } else if (s.state === "disabled") out.push(`${name}: ${s.reason}`);
  }
  out.push(...config.problems);
  return out;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
