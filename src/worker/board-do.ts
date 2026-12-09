import { DurableObject } from "cloudflare:workers";
import { applyOp, type BoardState, emptyState, type Op, StateError, type StateStore } from "../state/state";

/**
 * Holds what agents have put on the board. A Durable Object, not KV, because
 * two calls in a row ("add milk", "add eggs") must each see the other's
 * write; KV is only eventually consistent and would drop one of them.
 */
export class BoardStateObject extends DurableObject {
  async read(): Promise<BoardState> {
    return (await this.ctx.storage.get<BoardState>("state")) ?? emptyState();
  }

  /** Errors travel as values: exception classes do not survive the RPC boundary. */
  async apply(op: Op, today: string): Promise<ApplyReply> {
    try {
      const r = applyOp(await this.read(), op, today);
      await this.ctx.storage.put("state", r.state);
      return { ok: true, ...r };
    } catch (e) {
      if (e instanceof StateError) return { ok: false, error: e.message };
      throw e;
    }
  }
}

type ApplyReply = { ok: true; state: BoardState; result: Record<string, unknown> } | { ok: false; error: string };

export class DurableStateStore implements StateStore {
  constructor(private ns: DurableObjectNamespace<BoardStateObject>) {}

  private stub() {
    return this.ns.get(this.ns.idFromName("board"));
  }

  async get(): Promise<BoardState> {
    return (await this.stub().read()) as BoardState;
  }

  async apply(op: Op, today: string) {
    const r = (await this.stub().apply(op, today)) as unknown as ApplyReply;
    if (!r.ok) throw new StateError(r.error);
    return { state: r.state, result: r.result };
  }
}
