import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { parseConfig } from "../src/config";
import { etagFor, fromPanel, orientationOf, toPanel } from "../src/device/orientation";
import { BOARDS, boardKey, type FrameModel, PANELS, pixelsOf } from "../src/device/spec";
import { currentBoard, framesInUse, keysOf, type PipelineContext, refresh, renderDashboard } from "../src/pipeline";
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
  /** The frame calls, standing on this side. */
  const stand = (orientation?: number, frame: FrameModel = "L", at = FIXTURE_NOW) =>
    putJson(ctx.store, keysOf(frame).telemetry, { receivedAt: at.toISOString(), display: PANELS[frame].display, orientation });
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

  it.each(BOARDS.map((b) => [boardKey(b), b] as const))("turns the board the way the panel takes it, and back (%s)", (_, board) => {
    const { width, height } = pixelsOf(board);
    const { raster } = PANELS[board.frame];
    const across = pixelsOf({ ...board, orientation: raster }).width;
    const codes = Uint8Array.from({ length: width * height }, (_, i) => (i * 7919) % 251);
    const turned = toPanel(codes, board);
    if (board.orientation === raster) expect(turned).toBe(codes);
    expect(Buffer.compare(fromPanel(turned, board), codes)).toBe(0);
    // A turn and not a mirror image: going right along the board, then down, is a quarter turn on the panel too.
    const where = (x: number, y: number) => {
      const one = new Uint8Array(width * height);
      one[y * width + x] = 1;
      const i = toPanel(one, board).indexOf(1);
      return [i % across, Math.floor(i / across)];
    };
    const [o, right, below] = [where(0, 0), where(1, 0), where(0, 1)];
    const [ax, ay, bx, by] = [right[0] - o[0], right[1] - o[1], below[0] - o[0], below[1] - o[1]];
    expect(ax * by - ay * bx).toBe(1);
  });

  it("puts the top left corner where the firmware's own rotation puts it", () => {
    const corner = (board: (typeof BOARDS)[number]) => {
      const { width, height } = pixelsOf(board);
      const one = new Uint8Array(width * height);
      one[0] = 1;
      const across = pixelsOf({ ...board, orientation: PANELS[board.frame].raster }).width;
      const i = toPanel(one, board).indexOf(1);
      return [i % across, Math.floor(i / across)];
    };
    // A portrait pixel (u, v) is at (799 - v, u) on the small panel.
    expect(corner({ frame: "7", orientation: "portrait" })).toEqual([799, 0]);
    expect(corner({ frame: "7", orientation: "landscape" })).toEqual([0, 0]);
    expect(corner({ frame: "L", orientation: "landscape" })).toEqual([0, 1599]);
  });
});

describe("the board", () => {
  it("follows the frame when it is turned, and stays when it does not say", async () => {
    const { ctx, stand } = world();
    expect(await currentBoard(ctx)).toEqual({ frame: "L", orientation: "portrait" });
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
    await ctx.state!.apply({ op: "set_layout", board: { frame: "L", orientation: "landscape" }, layout }, "2026-12-09");
    expect((await renderDashboard(ctx)).layout).toMatchObject({ custom: false });
    await stand(0);
    expect(await renderDashboard(ctx)).toMatchObject({ layout: { name: "Wide", custom: true }, width: 1600, height: 1200 });
  });
});

describe("two frames on one deployment", () => {
  const DAY = 86_400_000;
  const later = (days: number) => new Date(FIXTURE_NOW.getTime() + days * DAY);

  it("draws for the frames that call, the last one first", async () => {
    const { ctx, stand } = world();
    expect(await framesInUse(ctx)).toEqual(["L"]);
    await stand(1, "7", later(-1));
    expect(await framesInUse(ctx)).toEqual(["7"]);
    await stand(1, "L");
    expect(await framesInUse(ctx)).toEqual(["L", "7"]);
    expect(await framesInUse({ ...ctx, now: later(29.5) })).toEqual(["L"]);
    expect(await framesInUse({ ...ctx, now: later(300) })).toEqual(["L"]);
  });

  it("keeps their images, layouts and sides apart", async () => {
    const { ctx, stand } = world();
    await stand(1, "L");
    await stand(0, "7");
    const layout = { frame: "7", orientation: "landscape", name: "Hall", rows: [{ height: "fill", widgets: [{ type: "date" }] }] };
    await ctx.state!.apply({ op: "set_layout", board: { frame: "7", orientation: "landscape" }, layout }, "2026-12-09");
    const large = await refresh({ ...ctx, frame: "L" });
    const small = await refresh({ ...ctx, frame: "7" });
    expect(large).toMatchObject({ orientation: "portrait", layout: { name: "Family", custom: false } });
    expect(small).toMatchObject({ orientation: "landscape", layout: { name: "Hall", custom: true } });
    expect(await refresh({ ...ctx, frame: "L" })).toMatchObject({ drawn: false, etag: large.etag });
    const sizes = await Promise.all((["L", "7"] as const).map(async (f) => (await ctx.store.getBytes(keysOf(f).image))!.value.length));
    expect(sizes).toEqual([118 + (1200 * 1600) / 2, 118 + (800 * 480) / 2]);
  });
});
