import { STATE } from "../state/state";

/**
 * What versions before 236bbe1 kept, under names nothing reads any more. Among
 * it are the calendars' addresses, so it is not to lie around. It only goes when
 * there is something in its place: a deployment that skipped 236bbe1, which
 * moved it all over, still has it here and can go back to do that.
 * To be deleted once every deployment has been through it.
 */
interface Kv {
  get<T>(key: string): T | undefined;
  delete(key: string): unknown;
}

const OLD = ["state", "board", "store:background:index"].concat(
  ["frame:bmp", "frame:status", "device:telemetry", "device:settings"].flatMap((key) => [`store:${key}`, `store:${key}:7`]),
);

export function removeLeftovers(kv: Kv): void {
  if (kv.get(STATE) === undefined) {
    if (OLD.some((key) => kv.get(key) !== undefined)) {
      console.warn("There is data from an older version, which this one cannot read. See Updating in docs/deploy.md");
    }
    return;
  }
  const index = kv.get<{ value: string }>("store:background:index");
  const made = index ? (JSON.parse(index.value) as { id: string }[]) : [];
  for (const { id } of made) kv.delete(`store:background:${id}:source`);
  for (const key of OLD) kv.delete(key);
}
