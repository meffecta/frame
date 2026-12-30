import { applyOp, type BoardState, emptyState, type Op, type StateStore } from "../state/state";
import type { Store } from "../store";
import { STATE } from "./migrate";

interface Entry {
  value: string | Uint8Array;
  metadata?: unknown;
  /** Epoch ms after which the entry is gone. */
  expires?: number;
}

/** `Store` on the Durable Object's own SQLite storage. Entries are namespaced away from the board state. */
export class DurableStore implements Store {
  constructor(private kv: SyncKvStorage) {}

  private read(key: string): Entry | undefined {
    const e = this.kv.get<Entry>(`store:${key}`);
    return e && (e.expires === undefined || e.expires > Date.now()) ? e : undefined;
  }

  async getText(key: string) {
    const e = this.read(key);
    if (!e) return null;
    return typeof e.value === "string" ? e.value : new TextDecoder().decode(e.value);
  }

  async getBytes<M>(key: string) {
    const e = this.read(key);
    if (!e) return null;
    const value = typeof e.value === "string" ? new TextEncoder().encode(e.value) : e.value;
    return { value, metadata: (e.metadata ?? null) as M | null };
  }

  async put(key: string, value: string | Uint8Array, options?: { metadata?: unknown; expirationTtl?: number }) {
    const expires = options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : undefined;
    this.kv.put<Entry>(`store:${key}`, { value, metadata: options?.metadata, expires });
  }

  async delete(key: string) {
    this.kv.delete(`store:${key}`);
  }

  /** Delete cache entries that have expired. */
  sweep(): void {
    const now = Date.now();
    const gone = [...this.kv.list<Entry>({ prefix: "store:cache:" })].filter(([, e]) => e.expires !== undefined && e.expires <= now);
    for (const [key] of gone) this.kv.delete(key);
  }
}

/** The content and the frames. Read, change and write happen in one go, so no two calls can overwrite each other. */
export class DurableStateStore implements StateStore {
  constructor(private kv: SyncKvStorage) {}

  read(): BoardState {
    return { ...emptyState(), ...this.kv.get<BoardState>(STATE) };
  }

  async get(): Promise<BoardState> {
    return this.read();
  }

  async apply(op: Op, today: string) {
    const r = applyOp(this.read(), op, today);
    this.kv.put(STATE, r.state);
    return r;
  }
}
