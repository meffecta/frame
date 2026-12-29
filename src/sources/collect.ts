import type { Config } from "../config";
import { type AnySource, readSettings, type SourceContext, type SourceRequest } from "../kit/source";
import { getJson, putJson, type Store } from "../store";
import { localDateKey, withTimeout } from "../time";

/**
 * Loads what the widgets on the board have asked for: each request once,
 * all at the same time, with a time limit. One that fails falls back to its
 * last good answer.
 */

export type SourceState =
  | { state: "ok"; loadedAt: string; ms: number }
  | { state: "stale"; loadedAt: string; error: string }
  | { state: "failed"; error: string }
  | { state: "off"; reason: string };

export interface Answer {
  source: AnySource;
  status: SourceState;
  /** Undefined unless the state is "ok" or "stale". */
  data?: unknown;
}
/** Answers by the key of the request. */
export type Answers = ReadonlyMap<string, Answer>;

export interface CollectContext {
  config: Config;
  now: Date;
  store: Store;
  fetch: typeof fetch;
  /** Take answers up to this old instead of loading again. For previews, which come many a minute. */
  reuseMs?: number;
}

/** Older answers than this are not shown at all. */
const MAX_AGE_S = 24 * 3600;

interface Kept {
  data: unknown;
  loadedAt: string;
}

export async function collect(requests: SourceRequest[], ctx: CollectContext): Promise<Answers> {
  const wanted = new Map(requests.map((r) => [r.key, r]));
  const answers = await Promise.all([...wanted.values()].map(async (r) => [r.key, await answer(r, ctx)] as const));
  return new Map(answers);
}

async function answer({ source, params, key }: SourceRequest, ctx: CollectContext): Promise<Answer> {
  const { config, now } = ctx;
  const settings = readSettings(source, config);
  if ("missing" in settings) return { source, status: { state: "off", reason: settings.missing } };

  const today = localDateKey(now, config.timezone);
  const lastKey = `cache:last:${key}`;
  const last = async (maxMs: number) => {
    const kept = await getJson<Kept>(ctx.store, lastKey);
    if (!kept || now.getTime() - Date.parse(kept.loadedAt) >= maxMs) return undefined;
    return source.stillGood && !source.stillGood(kept.data, { today, now }) ? undefined : kept;
  };

  if (ctx.reuseMs) {
    const kept = await last(ctx.reuseMs);
    if (kept) return { source, status: { state: "ok", loadedAt: kept.loadedAt, ms: 0 }, data: kept.data };
  }

  const started = Date.now();
  try {
    const store = scoped(ctx.store, `cache:${source.id}:`);
    const own: SourceContext<Record<string, unknown>> = {
      config,
      now,
      today,
      settings: settings.values,
      fetch: ctx.fetch,
      store,
      async remember<T>(name: string, seconds: number, load: () => Promise<T>): Promise<T> {
        const kept = await getJson<{ value: T }>(store, `once:${name}`);
        if (kept) return kept.value;
        const value = await load();
        await putJson(store, `once:${name}`, { value }, seconds);
        return value;
      },
    };
    const data = await withTimeout(source.load(own, params), source.timeoutMs ?? 10_000);
    const loadedAt = now.toISOString();
    await putJson(ctx.store, lastKey, { data, loadedAt } satisfies Kept, MAX_AGE_S);
    return { source, status: { state: "ok", loadedAt, ms: Date.now() - started }, data };
  } catch (e) {
    // Addresses can hold a key, and this is shown on /status and logged.
    const error = (e instanceof Error ? e.message : String(e)).replace(/\b[a-z]+:\/\/[^\s"']+/gi, "(address)");
    console.error(`[source:${source.id}] ${error}`);
    const kept = await last(MAX_AGE_S * 1000);
    if (kept) return { source, status: { state: "stale", loadedAt: kept.loadedAt, error }, data: kept.data };
    return { source, status: { state: "failed", error } };
  }
}

/** The part of the store under a prefix, so that no two sources can mix up their keys. */
function scoped(store: Store, prefix: string): Store {
  return {
    getText: (key) => store.getText(prefix + key),
    getBytes: (key) => store.getBytes(prefix + key),
    put: (key, value, options) => store.put(prefix + key, value, options),
    delete: (key) => store.delete(prefix + key),
  };
}
