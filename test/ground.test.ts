import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { BackgroundError, backgroundPixels, backgroundSource, PHOTO_BYTES, saveBackground } from "../src/backgrounds";
import { parseConfig } from "../src/config";
import { Code, HEIGHT, OPEN, WIDTH } from "../src/device/spec";
import { place } from "../src/layout/engine";
import { parseLayout } from "../src/layout/schema";
import { previewLayout, refresh, renderDashboard } from "../src/pipeline";
import { areas, fillOpen } from "../src/render/ground";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";

const config = parseConfig(FIXTURE_CONFIG);
const assets = loadNodeAssets();
const edit = { zoom: 1, x: 0.5, y: 0.5, fade: 0, contrast: 1, colour: 1 };
const orientation = "portrait" as const;
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const plain = (code: number) => new Uint8Array(PHOTO_BYTES).fill((code << 4) | code);
const world = (store = new MemoryStore()) => ({
  config,
  now: FIXTURE_NOW,
  store,
  fetch: fixtureFetch,
  assets,
  state: new MemoryStateStore(),
});
const at = (codes: Uint8Array, x: number, y: number) => codes[y * WIDTH + x];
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
    expect(people.rect.y + people.rect.h).toBeLessThanOrEqual(HEIGHT - 46);
  });
});

describe("a background photo", () => {
  it("shows in the space and around the boxes, and not in them", async () => {
    const ctx = world();
    const id = await saveBackground(ctx.store, { pixels: plain(Code.green), source: jpeg, edit, orientation });
    const r = await renderDashboard(ctx, { layout: { ...board(text({})), background: id } });
    expect(r.layoutProblems).toEqual([]);
    expect(at(r.codes, 600, 400)).toBe(Code.green);
    expect(at(r.codes, 5, 1400)).toBe(Code.green);
    expect(inRow(r.codes).has(Code.green)).toBe(false);
    expect(r.codes.includes(OPEN)).toBe(false);
  });

  it("without a box: text on the photo with an outline in the other colour", async () => {
    const ctx = world();
    const id = await saveBackground(ctx.store, { pixels: plain(Code.green), source: jpeg, edit, orientation });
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
    const id = await saveBackground(ctx.store, { pixels: plain(Code.green), source: jpeg, edit, orientation: "landscape" });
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
    for (const c of [Code.green, Code.blue])
      ids.push(await saveBackground(ctx.store, { pixels: plain(c), source: jpeg, edit, orientation }));
    const use = (id: string) =>
      ctx.state.apply({ op: "set_layout", orientation, layout: { ...board(text({})), background: id } }, "2026-12-09");
    await use(ids[0]);
    await refresh(ctx);
    expect(await refresh(ctx)).toMatchObject({ drawn: false });
    await use(ids[1]);
    expect(await refresh(ctx)).toMatchObject({ drawn: true, changed: true });
  });

  it("is left open in a preview, so that filling it in gives exactly the finished picture", async () => {
    const ctx = world();
    const photo = plain(Code.yellow);
    const id = await saveBackground(ctx.store, { pixels: photo, source: jpeg, edit, orientation });
    const layout = board(text({ box: false }));
    const open = await previewLayout(ctx, layout, true);
    expect(at(open.codes, 600, 400)).toBe(OPEN);
    const finished = await renderDashboard(ctx, { layout: { ...layout, background: id } });
    expect(Buffer.compare(fillOpen(open.codes, photo), finished.codes)).toBe(0);
  });
});

describe("saveBackground", () => {
  const save = (store: MemoryStore, first: number, inUse?: string) => {
    const pixels = plain(Code.white);
    pixels[0] = first;
    return saveBackground(store, { pixels, source: jpeg, edit, orientation }, [inUse]);
  };

  it("keeps a few and never throws away the one in use", async () => {
    const store = new MemoryStore();
    const shades = [0x00, 0x11, 0x22, 0x33, 0x55, 0x01, 0x02, 0x03];
    const first = await save(store, shades[0]);
    const ids = [first];
    for (const s of shades.slice(1)) ids.push(await save(store, s, first));
    const there = await Promise.all(ids.map(async (id) => (await backgroundPixels(store, id, orientation)) !== undefined));
    expect(there).toEqual([true, false, false, true, true, true, true, true]);
    expect(await backgroundSource(store, ids[1])).toBeUndefined();
  });

  it("refuses what the panel cannot show", async () => {
    const store = new MemoryStore();
    await expect(save(store, 0x40)).rejects.toThrow(BackgroundError);
    await expect(saveBackground(store, { pixels: new Uint8Array(10), source: jpeg, edit, orientation })).rejects.toThrow(/bytes/);
    await expect(saveBackground(store, { pixels: plain(6), source: new Uint8Array([1, 2]), edit, orientation })).rejects.toThrow(/JPEG/);
  });
});
