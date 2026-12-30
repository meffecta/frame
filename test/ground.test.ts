import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { BackgroundError, backgroundPixels, photoBytes, photos, removePhoto, saveBackground, savePhoto } from "../src/backgrounds";
import { type Board, Code, OPEN, sizeOf } from "../src/device/spec";
import { place } from "../src/layout/engine";
import { parseLayout } from "../src/layout/schema";
import { previewLayout, refresh, renderDashboard } from "../src/pipeline";
import { areas, fillOpen } from "../src/render/ground";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";

const config = fixtureConfig();
const assets = loadNodeAssets();
const edit = { zoom: 1, x: 0.5, y: 0.5, fade: 0, contrast: 1, colour: 1 };
const UPRIGHT = { frame: "L", orientation: "portrait" } as const;
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const plain = (code: number) => new Uint8Array(photoBytes(UPRIGHT)).fill((code << 4) | code);
/** A background made from the one photo there is. */
const keep = async (store: MemoryStore, made: { pixels: Uint8Array; edit: typeof edit; board: Board }) =>
  saveBackground(store, { ...made, photo: await savePhoto(store, jpeg) });
const world = (store = new MemoryStore()) => ({
  config,
  now: FIXTURE_NOW,
  store,
  fetch: fixtureFetch,
  assets,
  state: new MemoryStateStore(),
});
const at = (codes: Uint8Array, x: number, y: number) => codes[y * 1200 + x];
const layoutOf = (input: unknown) => parseLayout(input).layout!;

const text = (o: object) => ({ type: "text", text: "Hej", size: 100, ...o });
const board = (widget: object) => ({
  margin: 60,
  gap: 40,
  rows: [
    { height: "fill", bleed: true, widgets: [{ type: "space" }] },
    { height: 300, widgets: [widget] },
  ],
});
/** Colours in the text's row, inside its box. */
const inRow = (codes: Uint8Array) => {
  const seen = new Map<number, number>();
  for (let y = 1240; y < 1540; y++) for (let x = 60; x < 1140; x++) seen.set(at(codes, x, y), (seen.get(at(codes, x, y)) ?? 0) + 1);
  return seen;
};

describe("areas", () => {
  it("boxes meet half way in the gaps, reach a band that fills its own box, and stay clear of an open space", () => {
    const layout = layoutOf({
      margin: 60,
      gap: 41,
      rows: [
        { height: "fill", bleed: true, widgets: [{ type: "space" }] },
        { height: 200, widgets: [{ type: "date" }, { type: "weather" }] },
        { height: 200, bleed: true, widgets: [{ type: "hours" }] },
        { height: 200, widgets: [{ type: "people" }] },
      ],
    });
    const placed = place(layout).placed;
    const [space, date, weather, hours, people] = areas(layout, placed, true);
    expect([space.kind, date.kind, hours.kind]).toEqual(["open", "box", "own"]);
    expect(date.rect.x + date.rect.w).toBe(weather.rect.x);
    expect(date.rect.y + date.rect.h).toBe(hours.rect.y);
    expect(hours.rect.y + hours.rect.h).toBe(people.rect.y);
    expect(date.rect.y).toBeGreaterThan(space.rect.y + space.rect.h);
    expect(people.rect.y + people.rect.h).toBeLessThanOrEqual(1600 - 46);
  });
});

describe("a background photo", () => {
  it("shows in the space and around the boxes, and not in them", async () => {
    const ctx = world();
    const id = await keep(ctx.store, { pixels: plain(Code.green), edit, board: UPRIGHT });
    const r = await renderDashboard(ctx, { layout: { ...board(text({})), background: id } });
    expect(r.layoutProblems).toEqual([]);
    expect(at(r.codes, 600, 400)).toBe(Code.green);
    expect(at(r.codes, 5, 1400)).toBe(Code.green);
    expect(inRow(r.codes).has(Code.green)).toBe(false);
    expect(r.codes.includes(OPEN)).toBe(false);
  });

  it("without a box: text on the photo with an outline in the other colour", async () => {
    const ctx = world();
    const id = await keep(ctx.store, { pixels: plain(Code.green), edit, board: UPRIGHT });
    for (const [ink, own, rim] of [
      ["black", Code.black, Code.white],
      ["white", Code.white, Code.black],
    ] as const) {
      const { codes } = await renderDashboard(ctx, { layout: { ...board(text({ box: false, ink })), background: id } });
      expect([...inRow(codes).keys()].sort()).toEqual([Code.green, own, rim].sort());
      // Every step from the text to the photo goes over the outline.
      for (let y = 1240; y < 1540; y++) {
        for (let x = 60; x < 1139; x++) {
          const pair = [at(codes, x, y), at(codes, x + 1, y)];
          expect(pair.includes(own) && pair.includes(Code.green)).toBe(false);
        }
      }
    }
  });

  it("white text gets a black box, also when there is no photo", async () => {
    const { codes } = await renderDashboard(world(), { layout: board(text({ ink: "white", box: false })) });
    const seen = inRow(codes);
    expect(seen.get(Code.black)).toBeGreaterThan(seen.get(Code.white)!);
    expect(at(codes, 600, 400)).toBe(Code.white);
  });

  it("that is gone leaves white paper and says so", async () => {
    const r = await renderDashboard(world(), { layout: { ...board(text({})), background: "0".repeat(24) } });
    expect(r.layoutProblems.join()).toMatch(/photo is missing/);
    expect(at(r.codes, 600, 400)).toBe(Code.white);
  });

  it("is only for the way up it was cropped for", async () => {
    const ctx = world();
    const id = await keep(ctx.store, {
      pixels: plain(Code.green),
      edit,
      board: { ...UPRIGHT, orientation: "landscape" },
    });
    const upright = await renderDashboard(ctx, { layout: { ...board(text({})), background: id } });
    expect(upright.layoutProblems.join()).toMatch(/photo is missing/);
    const layout = { ...board(text({})), orientation: "landscape", background: id };
    const turned = await renderDashboard(ctx, { layout });
    expect(turned.layoutProblems).toEqual([]);
    expect(turned.codes[200 * turned.width + 1500]).toBe(Code.green);
  });

  it("draws the frame again when it is another photo", async () => {
    const ctx = world();
    const ids = [];
    for (const c of [Code.green, Code.blue]) ids.push(await keep(ctx.store, { pixels: plain(c), edit, board: UPRIGHT }));
    const use = (id: string) =>
      ctx.state.apply(
        { op: "set_layout", frame: "frame", orientation: "portrait", layout: { ...board(text({})), background: id } },
        "2026-12-09",
      );
    await use(ids[0]);
    await refresh(ctx);
    expect(await refresh(ctx)).toMatchObject({ drawn: false });
    await use(ids[1]);
    expect(await refresh(ctx)).toMatchObject({ drawn: true, changed: true });
  });

  it("is left open in a preview, so that filling it in gives exactly the finished picture", async () => {
    const ctx = world();
    const photo = plain(Code.yellow);
    const id = await keep(ctx.store, { pixels: photo, edit, board: UPRIGHT });
    const layout = board(text({ box: false }));
    const open = await previewLayout(ctx, layout, true);
    expect(at(open.codes, 600, 400)).toBe(OPEN);
    const finished = await renderDashboard(ctx, { layout: { ...layout, background: id } });
    expect(Buffer.compare(fillOpen(open.codes, { size: open, cover: open.cover }, photo), finished.codes)).toBe(0);
  });

  it("shows through see-through boxes, as much as asked for", async () => {
    const ctx = world();
    const photo = plain(Code.blue);
    const id = await keep(ctx.store, { pixels: photo, edit, board: UPRIGHT });
    /** How much of the row is still the photo, and the finished picture. */
    const draw = async (boxes: number, ink = "black") => {
      const { codes, layoutProblems } = await renderDashboard(ctx, { layout: { ...board(text({ ink })), boxes, background: id } });
      expect(layoutProblems).toEqual([]);
      for (const c of new Set(codes)) expect(Object.values(Code)).toContain(c);
      const seen = inRow(codes);
      return { codes, blue: (seen.get(Code.blue) ?? 0) / (300 * 1080) };
    };
    const [solid, most, half, none] = await Promise.all([100, 75, 50, 0].map((b) => draw(b)));
    expect(solid.blue).toBe(0);
    expect(most.blue).toBeGreaterThan(0.15);
    expect(half.blue).toBeGreaterThan(most.blue + 0.1);
    expect(none.blue).toBeGreaterThan(half.blue + 0.1);
    // No boxes is the same as taking the box off every widget.
    const off = await renderDashboard(ctx, { layout: { ...board(text({ box: false })), background: id } });
    expect(Buffer.compare(none.codes, off.codes)).toBe(0);
    // White text gets black paper, and the text itself is always whole.
    const dark = inRow((await draw(75, "white")).codes);
    expect(dark.get(Code.black)).toBeGreaterThan(dark.get(Code.white)!);
  });

  it("changes nothing without a photo, however see-through the boxes are", async () => {
    const [a, b] = await Promise.all([100, 40].map((boxes) => renderDashboard(world(), { layout: { ...board(text({})), boxes } })));
    expect(a.etag).toBe(b.etag);
  });
});

describe("the small frame", () => {
  it("gets the same areas in its own, fewer pixels, with no gaps between boxes that meet", () => {
    const layout = layoutOf({
      frame: "7",
      margin: 35,
      gap: 31,
      rows: [
        { height: 133, widgets: [{ type: "date" }, { type: "weather" }] },
        { height: 217, widgets: [{ type: "people" }] },
        { height: "fill", widgets: [{ type: "notes" }] },
      ],
    });
    const [date, weather, people, notes] = areas(layout, place(layout).placed, true).map((a) => a.rect);
    expect(sizeOf(layout)).toEqual({ width: 600, height: 1000 });
    expect(date.x + date.w).toBe(weather.x);
    expect(date.y + date.h).toBe(people.y);
    expect(people.y + people.h).toBe(notes.y);
    for (const r of [date, weather, people, notes]) {
      for (const n of Object.values(r)) expect(Number.isInteger(n)).toBe(true);
      expect(r.x + r.w).toBeLessThanOrEqual(480);
      expect(r.y + r.h).toBeLessThanOrEqual(800);
    }
  });

  it("shows a photo behind the widgets", async () => {
    const ctx = world();
    const small = { ...UPRIGHT, frame: "7" } as const;
    const pixels = new Uint8Array(photoBytes(small)).fill((Code.green << 4) | Code.green);
    const id = await keep(ctx.store, { pixels, edit, board: small });
    const r = await renderDashboard(ctx, { layout: { ...board(text({})), frame: "7", background: id } });
    expect(r).toMatchObject({ layoutProblems: [], width: 480, height: 800 });
    expect(r.codes[0]).toBe(Code.green);
    expect(new Set(r.codes)).toEqual(new Set([Code.green, Code.white, Code.black]));
  });
});

describe("photos", () => {
  const save = async (store: MemoryStore, first: number, inUse?: string) => {
    const pixels = plain(Code.white);
    pixels[0] = first;
    const photo = await savePhoto(store, jpeg);
    return saveBackground(store, { pixels, photo, edit, board: UPRIGHT }, [inUse]);
  };

  it("leave a few backgrounds behind, and never lose the one in use", async () => {
    const store = new MemoryStore();
    const shades = [0x00, 0x11, 0x22, 0x33, 0x55, 0x01, 0x02, 0x03];
    const first = await save(store, shades[0]);
    const ids = [first];
    for (const s of shades.slice(1)) ids.push(await save(store, s, first));
    const there = await Promise.all(ids.map(async (id) => (await backgroundPixels(store, id, UPRIGHT)) !== undefined));
    expect(there).toEqual([true, false, false, true, true, true, true, true]);
    // The photo they were all made from is kept once, and stays.
    expect(await photos(store)).toHaveLength(1);
  });

  it("are removed when asked, with what was made from them, but not from under a frame", async () => {
    const store = new MemoryStore();
    const id = await save(store, 0x11);
    const [photo] = await photos(store);
    await expect(removePhoto(store, photo, [id])).rejects.toThrow(/on a frame/);
    await removePhoto(store, photo, []);
    expect(await photos(store)).toEqual([]);
    expect(await backgroundPixels(store, id, UPRIGHT)).toBeUndefined();
  });

  it("are refused when the panel or the store cannot take them", async () => {
    const store = new MemoryStore();
    await expect(save(store, 0x40)).rejects.toThrow(BackgroundError);
    const photo = await savePhoto(store, jpeg);
    await expect(saveBackground(store, { pixels: new Uint8Array(10), photo, edit, board: UPRIGHT })).rejects.toThrow(/bytes/);
    await expect(saveBackground(store, { pixels: plain(6), photo: "0".repeat(24), edit, board: UPRIGHT })).rejects.toThrow(/No such/);
    await expect(savePhoto(store, new Uint8Array([1, 2]))).rejects.toThrow(/JPEG/);
  });
});
