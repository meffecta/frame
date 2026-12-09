import type { Store } from "../store";

export class KvStore implements Store {
  constructor(private kv: KVNamespace) {}

  getText(key: string) {
    return this.kv.get(key, "text");
  }

  async getBytes<M>(key: string) {
    const r = await this.kv.getWithMetadata<M>(key, "arrayBuffer");
    return r.value ? { value: new Uint8Array(r.value), metadata: r.metadata } : null;
  }

  async put(key: string, value: string | Uint8Array, options?: { metadata?: unknown; expirationTtl?: number }) {
    await this.kv.put(key, value, options);
  }
}
