/**
 * Minimal key-value storage the pipeline needs. Backed by the Durable
 * Object's storage in production (src/worker/do-store.ts) and by memory in scripts and tests.
 */
export interface Store {
  getText(key: string): Promise<string | null>;
  getBytes<M = unknown>(key: string): Promise<{ value: Uint8Array; metadata: M | null } | null>;
  put(key: string, value: string | Uint8Array, options?: { metadata?: unknown; expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export async function getJson<T>(store: Store, key: string): Promise<T | null> {
  const text = await store.getText(key);
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function putJson(store: Store, key: string, value: unknown, expirationTtl?: number): Promise<void> {
  return store.put(key, JSON.stringify(value), expirationTtl ? { expirationTtl } : undefined);
}

export class MemoryStore implements Store {
  private data = new Map<string, { value: string | Uint8Array; metadata: unknown }>();

  async getText(key: string) {
    const e = this.data.get(key);
    if (!e) return null;
    return typeof e.value === "string" ? e.value : new TextDecoder().decode(e.value);
  }

  async getBytes<M>(key: string) {
    const e = this.data.get(key);
    if (!e) return null;
    const value = typeof e.value === "string" ? new TextEncoder().encode(e.value) : e.value;
    return { value, metadata: (e.metadata ?? null) as M | null };
  }

  async put(key: string, value: string | Uint8Array, options?: { metadata?: unknown }) {
    this.data.set(key, { value, metadata: options?.metadata });
  }

  async delete(key: string) {
    this.data.delete(key);
  }
}
