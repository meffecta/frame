import type { Config } from "./config";
import { encodeBmp4 } from "./device/bmp";
import { HEIGHT, WIDTH } from "./device/spec";
import type { Telemetry } from "./device/telemetry";
import { strings } from "./render/i18n";
import { Dashboard } from "./render/layout";
import { type RenderAssets, renderToCodes } from "./render/renderer";
import { collect, type SourceKey, type SourceState } from "./sources/index";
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
}

export interface PipelineContext {
  config: Config;
  now: Date;
  store: Store;
  fetch: typeof fetch;
  assets: RenderAssets;
}

/** Fetch all sources and render the dashboard. Pure apart from source caches in `store`. */
export async function renderDashboard(ctx: PipelineContext) {
  const started = Date.now();
  const telemetry = (await getJson<Telemetry>(ctx.store, KEYS.telemetry)) ?? undefined;
  const { data, status } = await collect(ctx);
  const notices = [...buildNotices(status, ctx.config), ...(data.calendar?.data.warnings ?? [])];
  const node = Dashboard({ now: ctx.now, config: ctx.config, data, telemetry, notices });
  const codes = await renderToCodes(node, ctx.assets);
  const bmp = encodeBmp4(codes, WIDTH, HEIGHT);
  return { codes, bmp, etag: await etagOf(bmp), sources: status, renderMs: Date.now() - started };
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
    problems: ctx.config.problems,
  };
  await putJson(ctx.store, KEYS.status, { ...status, checkedAt: ctx.now.toISOString() });
  return { ...status, bmp: r.bmp };
}

function buildNotices(status: Record<SourceKey, SourceState>, config: Config): string[] {
  const t = strings(config.locale);
  const label: Record<SourceKey, string> = { weather: t.weather, calendar: t.calendar };
  const out: string[] = [];
  for (const [key, s] of Object.entries(status) as [SourceKey, SourceState][]) {
    const name = label[key] ?? key;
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
