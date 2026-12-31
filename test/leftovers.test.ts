import { afterEach, describe, expect, it, vi } from "vitest";
import { STATE } from "../src/state/state";
import { removeLeftovers } from "../src/worker/leftovers";

const json = (value: unknown) => ({ value: JSON.stringify(value) });
const old = (): [string, unknown][] => [
  ["state", { rev: 7 }],
  ["board", { rev: 9 }],
  ["store:frame:bmp", { value: new Uint8Array([1]) }],
  ["store:frame:status:7", json({})],
  ["store:device:telemetry", json({})],
  ["store:background:index", json([{ id: "a" }, { id: "b" }])],
  ["store:background:a:source", { value: new Uint8Array([1]) }],
  ["store:background:b:source", { value: new Uint8Array([1]) }],
];
const used = (): [string, unknown][] => [
  [STATE, { rev: 12 }],
  ["store:frame:kitchen:image", { value: new Uint8Array([1]) }],
  ["store:frame:kitchen:status", json({})],
  // Named like a part of an old key.
  ["store:frame:bmp:telemetry", json({})],
  ["store:photo:index", json(["p"])],
  ["store:photo:p", { value: new Uint8Array([1]) }],
  ["store:background:made", json([{ id: "a" }])],
  ["store:background:a", { value: new Uint8Array([1]) }],
  ["store:cache:last:weather", json({})],
];
const kvOf = (entries: [string, unknown][]) => {
  const all = new Map(entries);
  return { all, get: <T>(key: string) => all.get(key) as T | undefined, delete: (key: string) => all.delete(key) };
};

describe("what older versions left", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("goes, and nothing that is in use goes with it", () => {
    const kv = kvOf([...old(), ...used()]);
    removeLeftovers(kv);
    expect([...kv.all]).toEqual(used());
    removeLeftovers(kv);
    expect([...kv.all]).toEqual(used());
  });

  it("stays when nothing has taken its place, and says so", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const kv = kvOf(old());
    removeLeftovers(kv);
    expect([...kv.all]).toEqual(old());
    expect(warn).toHaveBeenCalledOnce();
  });

  it("is nothing for someone who starts now", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    removeLeftovers(kvOf([]));
    expect(warn).not.toHaveBeenCalled();
  });
});
