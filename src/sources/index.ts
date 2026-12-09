import { getJson, putJson } from "../store";
import { type AlmanacData, almanacSource } from "./almanac";
import { type CalendarData, calendarSource } from "./calendar";
import { type ElectricityData, electricitySource } from "./electricity";
import type { Source, SourceContext, Sourced } from "./types";
import { type WeatherData, yrSource } from "./yr";

/**
 * Registry of integrations. To add one: write src/sources/<name>.ts exporting
 * a Source<T>, add it here, then read `ctx.data.<key>` in a widget (src/render/widgets/).
 * See docs/integrations.md.
 */
export const sources = {
  weather: yrSource as Source<WeatherData>,
  calendar: calendarSource as Source<CalendarData>,
  almanac: almanacSource as Source<AlmanacData>,
  electricity: electricitySource as Source<ElectricityData>,
} satisfies Record<string, Source<unknown>>;

type DataOf<S> = S extends Source<infer T> ? T : never;
export type SourceKey = keyof typeof sources;
export type DashboardData = { [K in SourceKey]?: Sourced<DataOf<(typeof sources)[K]>> };

export type SourceState =
  | { state: "ok"; loadedAt: string; ms: number }
  | { state: "stale"; loadedAt: string; error: string }
  | { state: "failed"; error: string }
  | { state: "disabled"; reason: string };

/** Last good results older than this are not shown at all. */
const MAX_STALE_MS = 24 * 3_600_000;

export async function collect(ctx: SourceContext): Promise<{ data: DashboardData; status: Record<SourceKey, SourceState> }> {
  const entries = await Promise.all(
    (Object.keys(sources) as SourceKey[]).map(async (key) => [key, await run(key, sources[key] as Source<unknown>, ctx)] as const),
  );
  const data: Record<string, Sourced<unknown>> = {};
  const status = {} as Record<SourceKey, SourceState>;
  for (const [key, r] of entries) {
    status[key] = r.status;
    if (r.result) data[key] = r.result;
  }
  return { data: data as DashboardData, status };
}

async function run(key: string, source: Source<unknown>, ctx: SourceContext): Promise<{ status: SourceState; result?: Sourced<unknown> }> {
  const reason = source.disabledReason(ctx.config);
  if (reason) return { status: { state: "disabled", reason } };

  const started = Date.now();
  try {
    const value = await withTimeout(source.load(ctx), source.timeoutMs ?? 10_000, key);
    const result: Sourced<unknown> = { data: value, loadedAt: ctx.now.toISOString(), stale: false };
    await putJson(ctx.store, `lastgood:${key}`, result);
    return { status: { state: "ok", loadedAt: result.loadedAt, ms: Date.now() - started }, result };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`[source:${key}] ${error}`);
    const last = await getJson<Sourced<unknown>>(ctx.store, `lastgood:${key}`);
    if (last && ctx.now.getTime() - Date.parse(last.loadedAt) < MAX_STALE_MS) {
      return { status: { state: "stale", loadedAt: last.loadedAt, error }, result: { ...last, stale: true, error } };
    }
    return { status: { state: "failed", error } };
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
