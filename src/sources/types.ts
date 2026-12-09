import type { Config } from "../config";
import type { Store } from "../store";

export interface SourceContext {
  config: Config;
  now: Date;
  store: Store;
  fetch: typeof fetch;
}

/**
 * A data integration. `load` fetches and normalises data for the layout; it
 * may throw. The pipeline handles timeouts, keeps the last good result and
 * falls back to it (marked stale) when `load` fails, so sources only need to
 * deal with their own upstream quirks (caching headers, auth, parsing).
 */
export interface Source<T> {
  id: string;
  /** Return a reason string when the source cannot run with this config (it is then skipped). */
  disabledReason(config: Config): string | undefined;
  load(ctx: SourceContext): Promise<T>;
  /** Per-source timeout; defaults to 10 s. */
  timeoutMs?: number;
  /** Extras: say nothing on the image when the source is not set up. */
  optional?: boolean;
}

export interface Sourced<T> {
  data: T;
  /** ISO time the data was successfully loaded. */
  loadedAt: string;
  /** True when this is a previous result reused because the latest load failed. */
  stale: boolean;
  error?: string;
}
