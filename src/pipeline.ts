import type { Config } from "./config";
import { encodeBmp4 } from "./device/bmp";
import { Color, HEIGHT, WIDTH } from "./device/spec";
import type { Telemetry } from "./device/telemetry";
import { resolveLayout } from "./layout/default";
import { place } from "./layout/engine";
import { buildContext } from "./render/context";
import { Dashboard } from "./render/dashboard";
import { strings } from "./render/i18n";
import { type RenderAssets, renderToCodes } from "./render/renderer";
import { collect, type SourceKey, type SourceState, sources } from "./sources/index";
import { emptyState, type StateStore } from "./state/state";
import { getJson, putJson, type Store } from "./store";
import { localParts } from "./time";

export const KEYS = {
  frame: "frame:bmp",
  status: "frame:status",
  telemetry: "device:telemetry",
} as const;

export interface FrameMeta {
  etag: string;
  renderedAt: string;
}

export interface RenderStatus extends FrameMeta {
  renderMs: number;
  changed: boolean;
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
}

export interface RenderOptions {
  /** Draw this layout instead of the stored or bundled one (for trying a layout out). */
  layout?: unknown;
}

/** Fetch all sources and render the dashboard. Pure apart from source caches in `store`. */
export async function renderDashboard(ctx: PipelineContext, options: RenderOptions = {}) {
  const started = Date.now();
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
  const codes = await renderToCodes(Dashboard({ ctx: rc, notices }), ctx.assets);
  const bmp = encodeBmp4(codes, WIDTH, HEIGHT);
  return {
    codes,
    bmp,
    etag: await etagOf(bmp),
    sources: status,
    renderMs: Date.now() - started,
    layout: { name: resolved.layout.name, custom: resolved.custom },
    layoutProblems,
  };
}

/** Render and store the frame image if it changed. Used by the cron trigger and on a cold start. */
export async function refresh(ctx: PipelineContext): Promise<RenderStatus & { bmp: Uint8Array }> {
  const r = await renderDashboard(ctx);
  const previous = await getJson<RenderStatus>(ctx.store, KEYS.status);
  const changed = previous?.etag !== r.etag;
  const renderedAt = changed || !previous ? ctx.now.toISOString() : previous.renderedAt;
  if (changed) {
    await ctx.store.put(KEYS.frame, r.bmp, { metadata: { etag: r.etag, renderedAt } satisfies FrameMeta });
  }
  const status: RenderStatus = {
    etag: r.etag,
    renderedAt,
    renderMs: r.renderMs,
    changed,
    sources: r.sources,
    problems: [...ctx.config.problems, ...r.layoutProblems.map((p) => `layout: ${p}`)],
    layout: r.layout,
  };
  await putJson(ctx.store, KEYS.status, { ...status, checkedAt: ctx.now.toISOString() });
  return { ...status, bmp: r.bmp };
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

async function etagOf(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  const hex = [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `"${hex}"`;
}
