import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { etagFor, fromPanel, toPanel, wayOf } from "../src/device/orientation";
import { BOARDS, boardKey, type FrameModel, PANELS, pixelsOf } from "../src/device/spec";
import { parseTelemetry } from "../src/device/telemetry";
import { FrameOptions, frameName } from "../src/frames";
import { currentBoard, framesInUse, identify, keysOf, type PipelineContext, refresh, renderDashboard } from "../src/pipeline";
import { Plan } from "../src/shows-schema";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore, putJson } from "../src/store";

const assets = loadNodeAssets();
const world = () => {
  const state = new MemoryStateStore();
  const ctx: PipelineContext & { state: MemoryStateStore } = {
    config: fixtureConfig(),
    now: FIXTURE_NOW,
    store: new MemoryStore(),
    fetch: fixtureFetch,
    assets,
    state,
  };
  /** A frame calls with this user name, standing on this side. Gives the name it has here. */
  const call = async (user: string, orientation?: number, model: FrameModel = "L", at = FIXTURE_NOW) => {
    const headers = new Headers({ "X-OpenPaper-Display": PANELS[model].display });
    if (orientation !== undefined) headers.set("X-OpenPaper-Orientation", String(orientation));
    const telemetry = parseTelemetry(headers, at)!;
    const name = await identify(ctx, user, telemetry);
    await putJson(ctx.store, keysOf(name).telemetry, telemetry);
    return name;
  };
  const stand = (orientation?: number) => call("frame", orientation);
  return { ctx, state, call, stand };
};

describe("the side the frame stands on", () => {
  it("is one of four", () => {
    expect([0, 1, 2, 3, undefined, 7].map(wayOf)).toEqual([
      "landscape",
      "portrait",
      "landscape-over",
      "portrait-over",
      undefined,
      undefined,
    ]);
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
    expect(await currentBoard(ctx)).toEqual({
      name: "frame",
      frame: "L",
      orientation: "portrait",
      way: "portrait",
      layout: "portrait",
    });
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
    const { ctx, state, stand } = world();
    await stand(0);
    await state.apply({ op: "set_frame", frame: "frame", options: FrameOptions.parse({ autoRotation: false }) }, "2026-12-09");
    expect(await refresh(ctx)).toMatchObject({ orientation: "portrait" });
  });

  const wall = (name: string) => ({ name, rows: [{ height: "fill", widgets: [{ type: "text", text: name }] }] });
  /** Adds the layouts, and makes the frame show them. */
  const show = async ({ state }: { state: MemoryStateStore }, names: string[], shows: object, frame = "frame") => {
    for (const name of names) await state.apply({ op: "set_layout", layout: wall(name) }, "2026-12-09");
    await state.apply({ op: "set_frame", frame, shows: Plan.parse(shows) }, "2026-12-09");
  };

  it("is another one upside down, when one has been chosen", async () => {
    const { ctx, stand } = world();
    await show(ctx, ["Day"], { portrait: { always: "day" } });
    await stand(3);
    const same = await refresh(ctx);
    expect(same).toMatchObject({ way: "portrait-over", layout: { id: "day", name: "Day" } });
    await show(ctx, ["Over"], { portrait: { always: "day" }, "portrait-over": { always: "over" } });
    expect(await refresh(ctx)).toMatchObject({ way: "portrait-over", orientation: "portrait", changed: true, layout: { name: "Over" } });
    await stand(undefined);
    expect(await refresh(ctx)).toMatchObject({ layout: { id: "over" }, drawn: false });
    await stand(1);
    expect(await refresh(ctx)).toMatchObject({ layout: { id: "day" }, etag: same.etag });
  });

  it("is another one on some days and hours, drawn in time for the wake", async () => {
    const { ctx } = world();
    const evening = { layout: "evening", days: [1, 2, 3, 4, 5], from: "18:30", to: "22:00" };
    await show(ctx, ["Evening"], { portrait: { always: "portrait", times: [evening] } });
    const shown = async (date: string, times: string[]) =>
      Promise.all(times.map(async (t) => (await currentBoard({ ...ctx, now: new Date(`${date}T${t}:00+01:00`) })).layout));
    // A Wednesday, and the Saturday after it.
    const times = ["12:00", "18:05", "18:15", "18:30", "20:10", "21:45", "22:00", "23:50"];
    expect(await shown("2026-12-09", times)).toEqual([
      "portrait",
      "portrait",
      "evening",
      "evening",
      "evening",
      "portrait",
      "portrait",
      "portrait",
    ]);
    expect(await shown("2026-12-12", times)).toEqual(times.map(() => "portrait"));
    expect(await refresh({ ...ctx, now: new Date("2026-12-09T18:15:00+01:00") })).toMatchObject({ layout: { name: "Evening" } });
  });

  it("is the one chosen for the way it stands", async () => {
    const { ctx, stand } = world();
    const layout = { ...wall("Wide"), orientation: "landscape" };
    await ctx.state.apply({ op: "set_layout", layout }, "2026-12-09");
    await ctx.state.apply({ op: "set_frame", frame: "frame", shows: { landscape: { always: "wide", times: [] } } }, "2026-12-09");
    expect((await renderDashboard(ctx)).layout).toMatchObject({ custom: false });
    await stand(0);
    expect(await renderDashboard(ctx)).toMatchObject({ layout: { name: "Wide", custom: true }, width: 1600, height: 1200 });
  });
});

describe("several frames", () => {
  const DAY = 86_400_000;
  const later = (days: number) => new Date(FIXTURE_NOW.getTime() + days * DAY);
  const hall = (name: string, layout = {}) => ({ name, rows: [{ height: "fill", widgets: [{ type: "date" }] }], ...layout });

  it("are known by the user name they log in with, and added when they first call", async () => {
    const { ctx, state, call } = world();
    expect(await framesInUse(ctx)).toEqual(["frame"]);
    await call("kitchen", 1, "L", later(-1));
    expect(await framesInUse(ctx)).toEqual(["kitchen"]);
    await call("Hall ", 1, "L");
    await call("office", 1, "7", later(-2));
    expect(Object.keys((await state.get()).frames)).toEqual(["kitchen", "hall", "office"]);
    expect(await framesInUse(ctx)).toEqual(["hall", "kitchen", "office"]);
    expect(await framesInUse({ ...ctx, now: later(29.5) })).toEqual(["hall"]);
    expect(await framesInUse({ ...ctx, now: later(300) })).toEqual(["hall"]);
    const { rev } = await state.get();
    await call("kitchen", 1);
    expect((await state.get()).rev).toBe(rev);
  });

  it("the first one takes over what was arranged before it called", async () => {
    const { ctx, state, call } = world();
    await state.apply({ op: "set_layout", layout: hall("Mine") }, "2026-12-09");
    await state.apply({ op: "set_frame", frame: "frame", shows: { portrait: { always: "mine", times: [] } } }, "2026-12-09");
    expect(await call("kitchen", 1)).toBe("kitchen");
    expect(Object.keys((await state.get()).frames)).toEqual(["kitchen"]);
    expect((await renderDashboard(ctx)).layout).toEqual({ id: "mine", name: "Mine", custom: true });
    // The next one gets the standard board.
    await call("hall", 1);
    expect((await renderDashboard({ ...ctx, frame: "hall" })).layout).toMatchObject({ custom: false });
  });

  it("of two models with the same user name get a name each", async () => {
    const { call } = world();
    expect(await call("frame", 1, "L")).toBe("frame");
    expect(await call("frame", 1, "7")).toBe("frame-7");
    expect(await call("frame", 1, "L")).toBe("frame");
  });

  it("get a name that is safe to keep things under, whatever they call themselves", () => {
    expect(["", "  ", "Köket", "a:b\n", "__proto__", "x".repeat(99)].map(frameName)).toEqual([
      "frame",
      "frame",
      "köket",
      "ab",
      "proto__",
      "x".repeat(40),
    ]);
  });

  it("have images, layouts, sides and wake times of their own", async () => {
    const { ctx, state, call } = world();
    await call("kitchen", 1);
    await call("bedroom", 0);
    await call("hall", 0, "7");
    await state.apply({ op: "set_layout", layout: hall("Bed", { orientation: "landscape" }) }, "2026-12-09");
    await state.apply({ op: "set_frame", frame: "bedroom", shows: { landscape: { always: "bed", times: [] } } }, "2026-12-09");
    const kitchen = await refresh({ ...ctx, frame: "kitchen" });
    expect(kitchen).toMatchObject({ orientation: "portrait", layout: { name: "Family", custom: false } });
    expect(await refresh({ ...ctx, frame: "bedroom" })).toMatchObject({ orientation: "landscape", layout: { name: "Bed", custom: true } });
    expect(await refresh({ ...ctx, frame: "hall" })).toMatchObject({ orientation: "landscape", layout: { custom: false } });
    expect(await refresh({ ...ctx, frame: "kitchen" })).toMatchObject({ drawn: false, etag: kitchen.etag });
    const size = async (name: string) => (await ctx.store.getBytes(keysOf(name).image))!.value.length;
    expect([await size("kitchen"), await size("bedroom"), await size("hall")]).toEqual([
      118 + (1200 * 1600) / 2,
      118 + (1200 * 1600) / 2,
      118 + (800 * 480) / 2,
    ]);
  });

  it("can show the same layout, and the same content", async () => {
    const { ctx, state, call } = world();
    await call("kitchen", 1);
    await call("hall", 1);
    await state.apply(
      { op: "set_layout", layout: { name: "Notes", rows: [{ height: "fill", widgets: [{ type: "notes" }] }] } },
      "2026-12-09",
    );
    for (const frame of ["kitchen", "hall"])
      await state.apply({ op: "set_frame", frame, shows: { portrait: { always: "notes", times: [] } } }, "2026-12-09");
    const both = async () => [(await refresh({ ...ctx, frame: "kitchen" })).etag, (await refresh({ ...ctx, frame: "hall" })).etag];
    const before = await both();
    expect(before[0]).toBe(before[1]);
    await state.apply({ op: "add_note", text: "Vattna" }, "2026-12-09");
    const after = await both();
    expect(after[0]).toBe(after[1]);
    expect(after[0]).not.toBe(before[0]);
  });
});
