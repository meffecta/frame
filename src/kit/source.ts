import type { z } from "zod";
import type { Config } from "../config";
import type { Store } from "../store";
import type { Local } from "./words";

/**
 * A data source: something widgets can ask for. It knows where the data comes
 * from and which settings it needs, and nothing about how it is drawn.
 *
 *   export const tides = defineSource({
 *     id: "tides",
 *     name: { en: "Tides", sv: "Tidvatten" },
 *     settings: { TIDES_KEY: z.string().describe("Key from tides.example") },
 *     load: async ({ fetch, settings }, params: { harbour: string }) => { ... },
 *   });
 *
 * A widget asks for it with `needs: (o) => ({ tides: tides({ harbour: o.harbour }) })`.
 */

/** Settings by the name of their environment variable. The value arrives as text; the schema checks and converts it. */
export type Settings = Record<string, z.ZodType>;
type Values<S extends Settings> = { [K in keyof S]: z.output<S[K]> };

export interface SourceContext<V = Record<never, never>> {
  config: Config;
  now: Date;
  /** Local date, YYYY-MM-DD. */
  today: string;
  /** This source's own settings, checked. */
  settings: V;
  /** Use this one, not the global: tests and `pnpm render` answer it from fixtures/. */
  fetch: typeof fetch;
  /** Storage of this source's own, for what the upstream wants cached. */
  store: Store;
  /** Load something once and keep it for `seconds`: for data that never changes, such as yesterday's prices. */
  remember<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T>;
}

export interface SourceSpec<T, S extends Settings, P> {
  /** Short, lower-case and unique. */
  id: string;
  /** What it is called on the board. */
  name: Local;
  settings?: S;
  /** Something the household's own settings must have, said as "set LATITUDE and LONGITUDE". */
  requires?(config: Config): string | undefined;
  /** Fetch and tidy up. Throw when it fails: timeouts, retries and falling back to the last good answer are taken care of. */
  load(ctx: SourceContext<Values<S>>, params: P): Promise<T>;
  /** Whether an answer from earlier can still be shown. Without it: for a day. Write it below `load`, which is where its type comes from. */
  stillGood?(data: T, ctx: { today: string; now: Date }): boolean;
  /** What went wrong with part of an answer, for the bottom of the board. */
  warnings?(data: T): string[];
  /** Defaults to 10 000. */
  timeoutMs?: number;
  /** Not worth a line at the bottom of the board when it is missing. */
  quiet?: boolean;
}

// biome-ignore lint/suspicious/noExplicitAny: what every source looks like once its own types are left behind
export type AnySource = SourceSpec<any, any, any>;

/** A source and what to ask it for. Two widgets with the same request share one answer. */
export interface SourceRequest<T = unknown> {
  source: AnySource;
  params: unknown;
  key: string;
  /** Only there for the type. */
  readonly data?: T;
}

export type Source<T, P = undefined> = ((...params: [P] extends [undefined] ? [] : [P]) => SourceRequest<T>) & { spec: AnySource };

export function defineSource<T, S extends Settings = Record<never, never>, P = undefined>(spec: SourceSpec<T, S, P>): Source<T, P> {
  const ask = (params?: unknown): SourceRequest<T> => ({
    source: spec,
    params,
    key: params === undefined ? spec.id : `${spec.id} ${JSON.stringify(params)}`,
  });
  return Object.assign(ask, { spec }) as Source<T, P>;
}

/** Read a source's settings, or say what has to be set. Never repeats a value: it may be a secret. */
export function readSettings(source: AnySource, config: Config): { values: Record<string, unknown> } | { missing: string } {
  const missing = source.requires?.(config);
  if (missing) return { missing };
  const values: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries((source.settings ?? {}) as Settings)) {
    const text = config.env[key]?.trim() || undefined;
    const r = schema.safeParse(text);
    if (!r.success) return { missing: text === undefined ? `set ${key}` : `${key} is not valid` };
    values[key] = r.data;
  }
  return { values };
}
