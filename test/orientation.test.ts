import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { parseConfig } from "../src/config";
import { etagFor, fromPanel, orientationOf, toPanel } from "../src/device/orientation";
import { HEIGHT, WIDTH } from "../src/device/spec";
import { currentOrientation, KEYS, type PipelineContext, refresh, renderDashboard } from "../src/pipeline";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore, putJson } from "../src/store";

const assets = loadNodeAssets();
const world = (vars: Record<string, string> = {}) => {
  const ctx: PipelineContext = {
    config: parseConfig({ ...FIXTURE_CONFIG, ...vars }),
    now: FIXTURE_NOW,
    store: new MemoryStore(),
    fetch: fixtureFetch,
    assets,
    state: new MemoryStateStore(),
  };
  const stand = (orientation?: number) => putJson(ctx.store, KEYS.telemetry, { at: FIXTURE_NOW.toISOString(), orientation });
  return { ctx, stand };
};

describe("the side the frame stands on", () => {
  it("is two to a layout: the firmware does the half turn itself", () => {
    expect([0, 1, 2, 3, undefined, 7].map(orientationOf)).toEqual(["landscape", "portrait", "landscape", "portrait", undefined, undefined]);
  });

  it("gives the same image another ETag when the frame has been turned over, so that it draws it again", () => {
    expect([1, 0, undefined].map((s) => etagFor('"abc"', s))).toEqual(['"abc"', '"abc"', '"abc"']);
    expect([2, 3].map((s) => etagFor('"abc"', s))).toEqual(['"abc-over"', '"abc-over"']);
  });

  it("turns the board a quarter for the panel, and back", () => {
    const codes = Uint8Array.from({ length: WIDTH * HEIGHT }, (_, i) => (i * 7919) % 251);
    expect(toPanel(codes, "portrait")).toBe(codes);
    const turned = toPanel(codes, "landscape");
    expect(Buffer.compare(fromPanel(turned, "landscape"), codes)).toBe(0);
    // A turn and not a mirror image: going right along the board, then down, is a quarter turn on the panel too.
    const where = (x: number, y: number) => {
      const one = new Uint8Array(WIDTH * HEIGHT);
      one[y * HEIGHT + x] = 1;
      const i = toPanel(one, "landscape").indexOf(1);
      return [i % WIDTH, Math.floor(i / WIDTH)];
    };
    const [o, right, below] = [where(0, 0), where(1, 0), where(0, 1)];
    const [ax, ay, bx, by] = [right[0] - o[0], right[1] - o[1], below[0] - o[0], below[1] - o[1]];
    expect(ax * by - ay * bx).toBe(1);
  });
});

describe("the board", () => {
  it("follows the frame when it is turned, and stays when it does not say", async () => {
    const { ctx, stand } = world();
    expect(await currentOrientation(ctx)).toBe("portrait");
    const upright = await refresh(ctx);
    expect(upright).toMatchObject({ orientation: "portrait", layout: { name: "Family" } });
    await stand(0);
    const turned = await refresh(ctx);
    expect(turned).toMatchObject({ orientation: "landscape", changed: true });
    await stand(undefined);
    expect(await refresh(ctx)).toMatchObject({ orientation: "landscape", drawn: false });
    await stand(3);
    expect(await refresh(ctx)).toMatchObject({ orientation: "portrait", etag: upright.etag });
  });

  it("is the same picture for both sides of an orientation", async () => {
    const { ctx, stand } = world();
    await stand(0);
    const { etag } = await refresh(ctx);
    await stand(2);
    expect(await refresh(ctx)).toMatchObject({ etag, changed: false });
  });

  it("stays upright when the frame has been told not to turn", async () => {
    const { ctx, stand } = world({ AUTO_ROTATION: "false" });
    await stand(0);
    expect(await refresh(ctx)).toMatchObject({ orientation: "portrait" });
  });

  it("draws the layout that was set for the way it stands", async () => {
    const { ctx, stand } = world();
    const layout = { orientation: "landscape", name: "Wide", rows: [{ height: "fill", widgets: [{ type: "text", text: "Wide" }] }] };
    await ctx.state!.apply({ op: "set_layout", orientation: "landscape", layout }, "2026-12-09");
    expect((await renderDashboard(ctx)).layout).toMatchObject({ custom: false });
    await stand(0);
    expect(await renderDashboard(ctx)).toMatchObject({ layout: { name: "Wide", custom: true }, width: HEIGHT, height: WIDTH });
  });
});
