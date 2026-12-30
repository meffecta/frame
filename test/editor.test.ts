import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as m from "../editor/model";
import { crop, dither, PLAIN, pack } from "../editor/photo";
import { complete, shelfOf, widgetSchemas } from "../editor/widgets";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { photoBytes } from "../src/backgrounds";
import { parseConfig } from "../src/config";
import { encodePreviewPng } from "../src/device/png";
import { BOARDS, boardKey, Code, sizeOf } from "../src/device/spec";
import { type EditorContext, type EditorState, handleEditor } from "../src/editor/http";
import { DEFAULT_LAYOUTS } from "../src/layout/default";
import { place } from "../src/layout/engine";
import { type AnyWidget, type Layout, layoutJsonSchema, parseLayout } from "../src/layout/schema";
import { boardsInUse, previewLayout, refresh, renderDashboard } from "../src/pipeline";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { fresh, widgets } from "../src/widgets/index";

const DEFAULT_LAYOUT = DEFAULT_LAYOUTS.L.portrait;
const BUNDLED = Object.fromEntries(BOARDS.map((b) => [boardKey(b), DEFAULT_LAYOUTS[b.frame][b.orientation]]));
/** A board with several widgets in a row, to pull about. */
const TODAY = parseLayout(JSON.parse(readFileSync("layouts/today.json", "utf8"))).layout!;
const UPRIGHT = { frame: "L", orientation: "portrait" } as const;
const shelf = shelfOf(widgets.map((w) => ({ ...w, fresh: fresh(w) as AnyWidget })));
const make = (type: string) => shelf[type].fresh;
const types = (l: Layout) => l.rows.map((r) => r.widgets.map((w) => w.type).join("+"));
/** What the backend would say about it. */
const sound = (l: Layout) => {
  const { layout, problems } = parseLayout(l);
  return layout ? place(layout).problems : problems;
};

describe("the shelf", () => {
  for (const [key, layout] of Object.entries(BUNDLED)) {
    it(`adds every widget in working order (${key})`, () => {
      for (const { type } of widgets) {
        const r = m.add(layout, make(type), { newRow: 1 }, shelf);
        expect(r.spot).toEqual({ row: 1, at: 0 });
        expect(sound(r.layout), type).toEqual([]);
      }
    });
  }
});

describe("changing a layout", () => {
  it("adds beside others and in a new row", () => {
    const beside = m.add(TODAY, make("list"), { row: 3, at: 1 }, shelf);
    expect(types(beside.layout)[3]).toBe("upcoming+list+notes");
    const below = m.add(TODAY, make("list"), { newRow: 4 }, shelf);
    expect(types(below.layout)).toEqual([...types(TODAY), "list"]);
  });

  it("moves within a row, to another row, and out into a row of its own", () => {
    expect(types(m.move(TODAY, { row: 0, at: 0 }, { row: 0, at: 2 }, shelf).layout)[0]).toBe("weather+date");
    const over = m.move(TODAY, { row: 1, at: 0 }, { row: 3, at: 0 }, shelf);
    expect(types(over.layout)).toEqual(["date+weather", "people", "hours+upcoming+notes"]);
    expect(over.spot).toEqual({ row: 2, at: 0 });
    const out = m.move(TODAY, { row: 3, at: 1 }, { newRow: 0 }, shelf);
    expect(types(out.layout)).toEqual(["notes", "date+weather", "hours", "people", "upcoming"]);
    const row = m.move(TODAY, { row: 1, at: 0 }, { newRow: 4 }, shelf);
    expect(types(row.layout)).toEqual(["date+weather", "people", "upcoming+notes", "hours"]);
    expect(row.spot).toEqual({ row: 3, at: 0 });
    for (const l of [over, out, row]) expect(sound(l.layout)).toEqual([]);
  });

  it("changes the colour behind all widgets at once, but not of those that have none", () => {
    const l = m.setInk(TODAY, "white");
    for (const w of l.rows.flatMap((r) => r.widgets)) expect(w.ink).toBe(w.type === "hours" ? undefined : "white");
    expect(m.inkOf(l)).toBe("white");
    expect(m.inkOf(m.setWidget(l, { row: 0, at: 0 }, { ink: "black" }))).toBeUndefined();
    expect(sound(l)).toEqual([]);
  });

  it("lets another row take up the space when the one that did is removed", () => {
    const l = m.remove(TODAY, { row: 2, at: 0 });
    expect(l.rows.filter((r) => r.height === "fill")).toHaveLength(1);
    expect(sound(l)).toEqual([]);
    const last = { ...TODAY, rows: [TODAY.rows[1]] };
    expect(m.remove(last, { row: 0, at: 0 })).toBe(last);
  });

  it("moves the line between two rows without moving the others", () => {
    const before = m.heights(TODAY);
    for (const [row, dy] of [
      [0, 60],
      [1, -80],
      [2, 40],
    ]) {
      const l = m.resizeRow(TODAY, row, dy);
      const want = before.map((h, i) => (i === row ? h + dy : i === row + 1 ? h - dy : h));
      expect(m.heights(l)).toEqual(want);
      expect(l.rows[2].height).toBe("fill");
    }
    for (const dy of [-5000, 5000]) for (const row of [0, 1, 2]) expect(sound(m.resizeRow(TODAY, row, dy))).toEqual([]);
  });

  it("moves the line between two widgets in twelfths", () => {
    const l = m.resizeColumn(TODAY, { row: 3, at: 0 }, 260);
    expect(l.rows[3].widgets.map((w) => w.span)).toEqual([10, 2]);
    expect(m.resizeColumn(TODAY, { row: 3, at: 0 }, 5000).rows[3].widgets.map((w) => w.span)).toEqual([11, 1]);
  });

  it.each(Object.keys(BUNDLED))("never leaves the backend anything to complain about, whatever is done in whatever order (%s)", (key) => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const all = widgets.map((w) => w.type);
    let l = BUNDLED[key];
    for (let i = 0; i < 4000; i++) {
      const spot = () => {
        const row = rnd(l.rows.length);
        return { row, at: rnd(l.rows[row].widgets.length) };
      };
      const target = (): m.Target => {
        if (rnd(2)) return { newRow: rnd(l.rows.length + 1) };
        const row = rnd(l.rows.length);
        return { row, at: rnd(l.rows[row].widgets.length + 1) };
      };
      const before = l.rows.flatMap((r) => r.widgets).length;
      const what = rnd(7);
      if (what === 0) l = m.add(l, make(all[rnd(all.length)]), target(), shelf).layout;
      else if (what === 1) l = m.remove(l, spot());
      else if (what === 2) {
        const r = m.move(l, spot(), target(), shelf);
        l = r.layout;
        expect(l.rows[r.spot.row].widgets[r.spot.at]).toBeDefined();
        expect(l.rows.flatMap((x) => x.widgets).length).toBe(before);
      } else if (what === 3) l = m.resizeRow(l, rnd(l.rows.length), rnd(600) - 300);
      else if (what === 4) l = m.resizeColumn(l, spot(), rnd(600) - 300);
      else if (what === 5)
        l = m.setRow(
          l,
          rnd(l.rows.length),
          [{ bleed: rnd(2) === 0 }, { height: 40 + rnd(sizeOf(l).height) }, { height: "fill" as const }][rnd(3)],
        );
      else l = m.setPage(l, rnd(2) ? { margin: rnd(161) } : { gap: rnd(121) });
      expect(sound(l), `step ${i}, change ${what}`).toEqual([]);
    }
  });
});

describe("a list being filled in", () => {
  it("leaves out entries that lack something, so that the layout stays valid", () => {
    const fields = widgetSchemas(layoutJsonSchema()).birthdays.properties.birthdays.items!.properties!;
    const whole = { name: "Alva", date: "2018-01-14" };
    const entries = complete([{ name: "", date: "" }, { name: "Noah", date: "" }, whole, { name: " ", date: "2018-01-14" }], fields);
    expect(entries).toEqual([whole]);
    const { layout, spot } = m.add(TODAY, make("birthdays"), { newRow: 1 }, shelf);
    expect(sound(m.setWidget(layout, spot!, { birthdays: entries }))).toEqual([]);
  });
});

describe("the photo", () => {
  const field = (r: number, g: number, b: number, w = 64, h = 64) => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < px.length; i += 4) px.set([r, g, b, 255], i);
    return px;
  };
  const flat = { ...PLAIN, contrast: 1, colour: 1 };
  const share = (codes: Uint8Array, code: number) => codes.filter((c) => c === code).length / codes.length;

  it("is cropped to the frame's shape, wherever it is placed", () => {
    expect(crop({ width: 4000, height: 3000 }, 1200, 1600, PLAIN)).toEqual({ sx: 875, sy: 0, sw: 2250, sh: 3000 });
    for (const x of [0, 0.3, 1]) {
      const c = crop({ width: 900, height: 3000 }, 1200, 1600, { ...PLAIN, zoom: 2.5, x, y: x });
      expect(c.sw / c.sh).toBeCloseTo(0.75);
      expect(c.sx).toBeGreaterThanOrEqual(0);
      expect(c.sx + c.sw).toBeLessThanOrEqual(900.001);
      expect(c.sy + c.sh).toBeLessThanOrEqual(3000.001);
    }
  });

  it("becomes panel colours: white and black stay clean, grey is a mix", () => {
    expect(share(dither(field(255, 255, 255), 64, 64, flat), Code.white)).toBe(1);
    expect(share(dither(field(0, 0, 0), 64, 64, flat), Code.black)).toBe(1);
    const grey = dither(field(128, 128, 128), 64, 64, flat);
    expect(new Set(grey).size).toBeGreaterThan(1);
    for (const c of new Set(grey)) expect(Object.values(Code)).toContain(c);
  });

  it("gets paler with fade, all the way to white", () => {
    const at = (fade: number) => share(dither(field(60, 90, 60), 64, 64, { ...flat, fade }), Code.white);
    expect(at(0.5)).toBeGreaterThan(at(0));
    expect(at(1)).toBe(1);
  });

  it("is packed the way the backend stores it", () => {
    expect([...pack(new Uint8Array([Code.black, Code.red, Code.white, Code.yellow]))]).toEqual([0x03, 0x65]);
  });
});

describe("/editor/api", () => {
  const assets = loadNodeAssets();
  const setup = () => {
    const store = new MemoryStore();
    const state = new MemoryStateStore();
    const config = parseConfig(FIXTURE_CONFIG);
    let fetched = 0;
    const base = {
      config,
      now: FIXTURE_NOW,
      store,
      state,
      assets,
      fetch: ((...a: Parameters<typeof fetch>) => {
        fetched++;
        return fixtureFetch(...a);
      }) as typeof fetch,
    };
    const ctx: EditorContext = {
      ...base,
      boards: () => boardsInUse(base),
      refresh: () => refresh(base),
      tryLayout: async (layout) => (await renderDashboard(base, { layout })).layoutProblems,
      preview: async (layout, photo) => {
        const { codes, width, height, cover } = await previewLayout({ ...base, reuseMs: 60_000 }, layout, photo);
        return encodePreviewPng(codes, width, height, "panel", cover);
      },
    };
    const call = (method: string, path: string, body?: unknown) => {
      const url = `https://frame.example/editor/api/${path}`;
      const init = { method, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) };
      return handleEditor(new Request(url, init), new URL(url), ctx);
    };
    return { call, state, fetched: () => fetched };
  };
  const photo = (code: number, edit: object = PLAIN, board = "portrait", bytes = photoBytes(UPRIGHT)) => {
    const form = new FormData();
    form.set("pixels", new Blob([new Uint8Array(bytes).fill((code << 4) | code)]));
    form.set("source", new Blob([new Uint8Array([0xff, 0xd8, 1, 2])]));
    form.set("edit", JSON.stringify(edit));
    form.set("board", board);
    return form;
  };

  it("says what is on the frame and what to start from", async () => {
    const s = (await (await setup().call("GET", "state")).json()) as EditorState;
    expect(s).toMatchObject({ inUse: [UPRIGHT], nextWake: "12:00", layouts: BUNDLED });
    // The standard board first, then every example in layouts/.
    for (const [key, layout] of Object.entries(BUNDLED)) expect(s.presets.find((p) => boardKey(p) === key)).toEqual(layout);
    const examples = readdirSync("layouts").map((f) => parseLayout(JSON.parse(readFileSync(`layouts/${f}`, "utf8"))).layout);
    expect(s.presets.length).toBe(BOARDS.length + examples.length);
    for (const example of examples) expect(s.presets).toContainEqual(example);
    expect(s.shelf.map((w) => w.type)).toEqual(widgets.map((w) => w.type));
    expect(s.shelf.find((w) => w.type === "notes")!.missing).toMatch(/API_TOKEN/);
    expect(s.shelf.find((w) => w.type === "weather")!.missing).toBeUndefined();
  });

  it("previews without storing anything, and without fetching the weather every time", async () => {
    const { call, state, fetched } = setup();
    const layout = DEFAULT_LAYOUT;
    const first = await call("POST", "preview", { layout });
    expect(first.headers.get("Content-Type")).toBe("image/png");
    const before = fetched();
    expect(before).toBeGreaterThan(0);
    expect((await call("POST", "preview", { layout, photo: true })).status).toBe(200);
    expect(fetched()).toBe(before);
    expect((await state.get()).layouts).toEqual({});
    expect((await call("POST", "preview", { layout: { rows: [] } })).status).toBe(422);
  });

  it("saves a layout with a photo and gives both back", async () => {
    const { call, state } = setup();
    const { id } = (await (await call("POST", "backgrounds", photo(Code.green, { ...PLAIN, zoom: 1.5 }))).json()) as { id: string };
    const saved = await call("PUT", "layout", { layout: { ...DEFAULT_LAYOUT, background: id } });
    expect(await saved.json()).toMatchObject({ layouts: { ...BUNDLED, portrait: { background: id } } });
    expect((await state.get()).layouts).toMatchObject({ portrait: { background: id } });
    expect(await (await call("GET", `backgrounds/${id}`)).json()).toEqual({ edit: { ...PLAIN, zoom: 1.5 } });
    const jpeg = await call("GET", `backgrounds/${id}/photo.jpg`);
    expect(jpeg.headers.get("Content-Type")).toBe("image/jpeg");
    expect([...new Uint8Array(await jpeg.arrayBuffer())]).toEqual([0xff, 0xd8, 1, 2]);
  });

  it("refuses what would not work, and changes nothing", async () => {
    const { call, state } = setup();
    for (const layout of [
      { rows: [] },
      { rows: [{ height: 1700, widgets: [{ type: "date" }] }] },
      { ...DEFAULT_LAYOUT, background: "0".repeat(24) },
    ]) {
      expect((await call("PUT", "layout", { layout })).status).toBe(422);
    }
    expect((await call("PUT", "layout", "nonsense")).status).toBe(400);
    expect((await call("POST", "backgrounds", photo(4))).status).toBe(422);
    expect((await call("POST", "backgrounds", photo(6, { zoom: 99 }))).status).toBe(422);
    expect((await call("POST", "backgrounds", photo(6, PLAIN, "sideways"))).status).toBe(422);
    expect((await call("POST", "backgrounds", { pixels: 1 })).status).toBe(400);
    expect((await call("GET", "backgrounds/../../state")).status).toBe(404);
    expect((await state.get()).rev).toBe(0);
  });

  it("keeps a layout and a photo for the small frame beside the large one's", async () => {
    const { call } = setup();
    const small = { frame: "7", orientation: "landscape" } as const;
    expect((await call("POST", "backgrounds", photo(Code.red, PLAIN, "7-landscape"))).status).toBe(422);
    const sent = await call("POST", "backgrounds", photo(Code.red, PLAIN, "7-landscape", photoBytes(small)));
    const { id } = (await sent.json()) as { id: string };
    const saved = await call("PUT", "layout", { layout: { ...DEFAULT_LAYOUTS["7"].landscape, background: id } });
    expect(await saved.json()).toMatchObject({ inUse: [UPRIGHT], layouts: { ...BUNDLED, "7-landscape": { background: id } } });
    // It was cropped for that board and is of no use on another.
    expect((await call("PUT", "layout", { layout: { ...DEFAULT_LAYOUTS["7"].portrait, background: id } })).status).toBe(422);
  });

  it.each([
    ["portrait", 1200, 1600],
    ["landscape", 1600, 1200],
    ["7-portrait", 480, 800],
    ["7-landscape", 800, 480],
  ])("draws a layout in the frame's own pixels, the way it stands (%s)", async (key, width, height) => {
    const png = new Uint8Array(await (await setup().call("POST", "preview", { layout: BUNDLED[key] })).arrayBuffer());
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([width, height]);
  });

  it("gives a new text something to say", () => {
    const w: AnyWidget = make("text");
    expect(w).toMatchObject({ type: "text", text: "Your text", box: true, ink: "black" });
  });
});
