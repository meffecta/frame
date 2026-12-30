import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as m from "../editor/model";
import { crop, dither, PLAIN, pack } from "../editor/photo";
import { shelfOf, suited, widgetSchemas } from "../editor/widgets";
import { FIXTURE_NOW, FIXTURE_SETTINGS, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { photoBytes, savePhoto } from "../src/backgrounds";
import { configFor } from "../src/config";
import { encodePreviewPng } from "../src/device/png";
import { BOARDS, boardKey, Code, sizeOf } from "../src/device/spec";
import { type EditorContext, type EditorState, handleEditor } from "../src/editor/http";
import { newFrame } from "../src/frames";
import { DEFAULT_LAYOUTS } from "../src/layout/default";
import { place } from "../src/layout/engine";
import { type AnyWidget, type Layout, layoutJsonSchema, parseLayout } from "../src/layout/schema";
import { boardsInUse, previewLayout, refresh, renderDashboard } from "../src/pipeline";
import { emptyState, MemoryStateStore } from "../src/state/state";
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

describe("a new widget", () => {
  const schemas = widgetSchemas(layoutJsonSchema());
  const none = { people: [], countdowns: [], lists: [] };
  const lists = [{ value: "packing", label: "Packing" }];
  it("shows a list there is, and is otherwise as it was made", () => {
    const list = make("list");
    expect(suited(list, schemas.list, { ...none, lists })).toEqual({ ...list, list: "packing" });
    expect(suited(list, schemas.list, { ...none, lists: [...lists, { value: "shopping", label: "Shopping" }] })).toEqual(list);
    for (const { type } of widgets) expect(suited(make(type), schemas[type], none)).toBe(make(type));
    // Without an occasion it shows the nearest, which is better than the first.
    const countdowns = [{ value: "trip", label: "The trip" }];
    expect(suited(make("countdown"), schemas.countdown, { ...none, countdowns })).toBe(make("countdown"));
  });
});

describe("/editor/api", () => {
  const assets = loadNodeAssets();
  const setup = () => {
    const store = new MemoryStore();
    const frames = { kitchen: newFrame("L"), hall: newFrame("7") };
    const state = new MemoryStateStore({ ...emptyState(), settings: FIXTURE_SETTINGS, frames });
    let fetched = 0;
    const base = {
      config: configFor(FIXTURE_SETTINGS),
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
      tryLayout: async (layout, frame) => (await renderDashboard({ ...base, frame }, { layout })).layoutProblems,
      preview: async (layout, photo, frame) => {
        const { codes, width, height, cover } = await previewLayout({ ...base, frame, reuseMs: 60_000 }, layout, photo);
        return encodePreviewPng(codes, width, height, "panel", cover);
      },
    };
    const call = (method: string, path: string, body?: unknown) => {
      const url = `https://frame.example/editor/api/${path}`;
      const init = {
        method,
        ...(body === undefined
          ? {}
          : { body: body instanceof FormData || body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body) }),
      };
      return handleEditor(new Request(url, init), new URL(url), ctx);
    };
    const open = async () => (await (await call("GET", "state")).json()) as EditorState;
    return { call, open, store, state, fetched: () => fetched };
  };
  const JPEG = new Uint8Array([0xff, 0xd8, 1, 2]);
  const upload = async (call: ReturnType<typeof setup>["call"], source = JPEG) =>
    ((await (await call("POST", "photos", source)).json()) as { id: string }).id;
  const made = (photo: string, code: number, edit: object = PLAIN, board = "portrait", bytes = photoBytes(UPRIGHT)) => {
    const form = new FormData();
    form.set("pixels", new Blob([new Uint8Array(bytes).fill((code << 4) | code)]));
    form.set("photo", photo);
    form.set("edit", JSON.stringify(edit));
    form.set("board", board);
    return form;
  };
  const { L, "7": SEVEN } = DEFAULT_LAYOUTS;

  it("says what is on each frame, what there is to show, and what to start from", async () => {
    const s = await setup().open();
    expect(s.frames).toMatchObject([
      { name: "kitchen", label: "kitchen", model: "L", stands: "portrait", nextWake: "12:00", layouts: L },
      { name: "hall", model: "7", layouts: SEVEN },
    ]);
    expect(s.content.settings.people.map((p) => p.name)).toEqual(["Alva", "Noah", "Sam", "Maja", "Farmor"]);
    expect(s.sources.map((x) => x.id).sort()).toEqual(["electricity", "weather"]);
    // The standard board first, then every example in layouts/.
    for (const [key, layout] of Object.entries(BUNDLED)) expect(s.presets.find((p) => boardKey(p) === key)).toEqual(layout);
    const examples = readdirSync("layouts").map((f) => parseLayout(JSON.parse(readFileSync(`layouts/${f}`, "utf8"))).layout);
    expect(s.presets.length).toBe(BOARDS.length + examples.length);
    for (const example of examples) expect(s.presets).toContainEqual(example);
    expect(s.shelf.map((w) => w.type)).toEqual(widgets.map((w) => w.type));
    expect(s.shelf.find((w) => w.type === "weather")!.missing).toBeUndefined();
  });

  it("previews without storing anything, and without fetching the weather every time", async () => {
    const { call, state, fetched } = setup();
    const layout = DEFAULT_LAYOUT;
    const first = await call("POST", "preview", { frame: "kitchen", layout });
    expect(first.headers.get("Content-Type")).toBe("image/png");
    const before = fetched();
    expect(before).toBeGreaterThan(0);
    expect((await call("POST", "preview", { frame: "kitchen", layout, photo: true })).status).toBe(200);
    expect(fetched()).toBe(before);
    expect((await state.get()).rev).toBe(0);
    expect((await call("POST", "preview", { frame: "kitchen", layout: { rows: [] } })).status).toBe(422);
  });

  it("saves a layout with a photo and gives both back", async () => {
    const { call, open } = setup();
    const photo = await upload(call);
    const edit = { ...PLAIN, zoom: 1.5 };
    const { id } = (await (await call("POST", "backgrounds", made(photo, Code.green, edit))).json()) as { id: string };
    const saved = await call("PUT", "layout", { frame: "kitchen", layout: { ...DEFAULT_LAYOUT, background: id } });
    expect(((await saved.json()) as EditorState).frames[0].layouts.portrait.background).toBe(id);
    expect((await open()).photos).toEqual([photo]);
    expect(await (await call("GET", `backgrounds/${id}`)).json()).toEqual({ photo, edit });
    const jpeg = await call("GET", `photos/${photo}`);
    expect(jpeg.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await jpeg.arrayBuffer())).toEqual(JPEG);
    // The photo is on a frame now.
    expect((await call("DELETE", `photos/${photo}`)).status).toBe(422);
    await call("PUT", "layout", { frame: "kitchen", layout: DEFAULT_LAYOUT });
    expect((await call("DELETE", `photos/${photo}`)).status).toBe(200);
    expect((await open()).photos).toEqual([]);
  });

  it("uses one photo on frames of different shapes", async () => {
    const { call, open } = setup();
    const photo = await upload(call);
    const small = { frame: "7", orientation: "landscape" } as const;
    expect((await call("POST", "backgrounds", made(photo, Code.red, PLAIN, "7-landscape"))).status).toBe(422);
    for (const [frame, layout, board, bytes] of [
      ["kitchen", L.portrait, "portrait", photoBytes(UPRIGHT)],
      ["hall", SEVEN.landscape, "7-landscape", photoBytes(small)],
    ] as const) {
      const { id } = (await (await call("POST", "backgrounds", made(photo, Code.red, PLAIN, board, bytes))).json()) as { id: string };
      expect((await call("PUT", "layout", { frame, layout: { ...layout, background: id } })).status).toBe(200);
      // It was cropped for that board and is of no use on another.
      expect((await call("PUT", "layout", { frame: "hall", layout: { ...SEVEN.portrait, background: id } })).status).toBe(422);
    }
    expect((await open()).photos).toEqual([photo]);
  });

  it("refuses what would not work, and changes nothing", async () => {
    const { call, state, store } = setup();
    const photo = await savePhoto(store, JPEG);
    for (const layout of [
      { rows: [] },
      { rows: [{ height: 1700, widgets: [{ type: "date" }] }] },
      { ...DEFAULT_LAYOUT, background: "0".repeat(24) },
    ]) {
      expect((await call("PUT", "layout", { frame: "kitchen", layout })).status).toBe(422);
    }
    expect((await call("PUT", "layout", { frame: "attic", layout: DEFAULT_LAYOUT })).status).toBe(422);
    expect((await call("PUT", "layout", "nonsense")).status).toBe(400);
    expect((await call("POST", "photos", new Uint8Array([1, 2, 3]))).status).toBe(422);
    expect((await call("POST", "backgrounds", made(photo, 4))).status).toBe(422);
    expect((await call("POST", "backgrounds", made(photo, 6, { zoom: 99 }))).status).toBe(422);
    expect((await call("POST", "backgrounds", made(photo, 6, PLAIN, "sideways"))).status).toBe(422);
    expect((await call("POST", "backgrounds", made("0".repeat(24), 6))).status).toBe(422);
    expect((await call("POST", "backgrounds", { pixels: 1 })).status).toBe(400);
    expect((await call("GET", "photos/../../state")).status).toBe(404);
    expect((await state.get()).rev).toBe(0);
  });

  it("adds, names and removes frames", async () => {
    const { call } = setup();
    const add = await call("POST", "frames", { name: "Office", model: "L" });
    expect(((await add.json()) as EditorState).frames.map((f) => f.name)).toContain("office");
    expect((await call("POST", "frames", { name: "office", model: "7" })).status).toBe(422);
    const options = { label: "Kontoret", wakeTimes: ["08:00", "13:00"], lowBatteryMv: 4400, autoRotation: false };
    const named = (await (await call("PUT", "frames", { name: "office", options })).json()) as EditorState;
    expect(named.frames.find((f) => f.name === "office")).toMatchObject({ label: "Kontoret", options, nextWake: "13:00" });
    for (const wrong of [
      { ...options, wakeTimes: ["25:00"] },
      { ...options, wakeTimes: [] },
      { ...options, downloadUrl: "https://x.example" },
    ]) {
      expect((await call("PUT", "frames", { name: "office", options: wrong })).status).toBe(422);
    }
    const left = (await (await call("DELETE", "frames", { name: "office" })).json()) as EditorState;
    expect(left.frames.map((f) => f.name)).toEqual(["kitchen", "hall"]);
  });

  describe("the content", () => {
    it("never shows a calendar's address, and keeps it when the calendar is renamed", async () => {
      const { call, open, state } = setup();
      const { content } = await open();
      expect(JSON.stringify(await open())).not.toMatch(/\.ics/);
      expect(content.settings.calendars[0]).toEqual({ id: "c1", name: "Familj", color: "black", host: "fixture.invalid" });
      const calendars = content.settings.calendars.map(({ host: _, ...c }) => ({ ...c, name: `${c.name} 2` }));
      const settings = { ...content.settings, calendars };
      const saved = await call("PUT", "content", { content: { settings }, before: { settings: content.settings } });
      expect(saved.status).toBe(200);
      expect(await saved.text()).not.toMatch(/\.ics/);
      expect((await state.get()).settings.calendars.map((c) => [c.name, c.url])).toEqual([
        ["Familj 2", "https://fixture.invalid/family.ics"],
        ["Sam 2", "https://fixture.invalid/sam.ics"],
      ]);
      const added = { ...settings, calendars: [...calendars, { id: "c9", name: "New", color: "red" }] };
      const refused = await call("PUT", "content", { content: { settings: added }, before: { settings: (await open()).content.settings } });
      expect(await refused.json()).toEqual({ error: 'The calendar "New" has no address' });
    });

    it("says what is wrong without repeating an address", async () => {
      const { call, open } = setup();
      const { settings } = (await open()).content;
      const bad = { id: "c9", name: "New", color: "red", url: "ftp://calendar.example/SECRET" };
      const r = await call("PUT", "content", { content: { settings: { ...settings, calendars: [bad] } }, before: { settings } });
      expect(r.status).toBe(422);
      expect(await r.text()).not.toMatch(/SECRET/);
    });

    it("stores notes, lists, meals and occasions, and gives new ones an id", async () => {
      const { call, open, state } = setup();
      const { notes, lists, meals, countdowns } = (await open()).content;
      const content = {
        notes: [{ text: "Vattna" }, { text: "Ring farmor", person: "Maja" }],
        lists: { shopping: { items: ["Mjölk"] }, packing: { title: "Resan", items: [] } },
        meals: { "2026-12-10": "Tacos" },
        countdowns: [
          { title: "Sportlov", date: "2027-03-01" },
          { title: "Julafton", date: "2026-12-24" },
        ],
      };
      expect((await call("PUT", "content", { content, before: { notes, lists, meals, countdowns } })).status).toBe(200);
      const now = await state.get();
      expect(now.notes.map((n) => n.id)).toEqual(["n1", "n2"]);
      expect(now.countdowns.map((c) => c.id)).toEqual(["julafton", "sportlov"]);
      expect(now).toMatchObject({ lists: content.lists, meals: content.meals });
      // A new name leaves the id: a widget can be set to it.
      const renamed = now.countdowns.map((c) => (c.id === "julafton" ? { ...c, title: "Julafton hos mormor" } : c));
      await call("PUT", "content", { content: { countdowns: renamed }, before: { countdowns: now.countdowns } });
      expect((await state.get()).countdowns[0]).toMatchObject({ id: "julafton", title: "Julafton hos mormor" });
    });

    it("does not overwrite what an agent has written in the meantime", async () => {
      const { call, open, state } = setup();
      const { notes, meals } = (await open()).content;
      await state.apply({ op: "add_note", text: "From an agent" }, "2026-12-09");
      expect((await call("PUT", "content", { content: { notes: [] }, before: { notes } })).status).toBe(409);
      expect((await state.get()).notes).toHaveLength(1);
      // The rest is as it was, and can be saved.
      expect((await call("PUT", "content", { content: { meals: { "2026-12-10": "Tacos" } }, before: { meals } })).status).toBe(200);
      expect((await state.get()).notes).toHaveLength(1);
    });
  });

  describe("export and import", () => {
    type File = { frames: Record<string, { layouts: Record<string, Record<string, unknown>> }>; settings: Record<string, unknown> };
    const exported = async (call: ReturnType<typeof setup>["call"]) => (await (await call("GET", "export")).json()) as File;

    it("takes everything to an empty deployment, but for photos", async () => {
      const from = setup();
      const photo = await upload(from.call);
      const { id } = (await (await from.call("POST", "backgrounds", made(photo, Code.green))).json()) as { id: string };
      await from.call("PUT", "layout", { frame: "kitchen", layout: { ...TODAY, background: id } });
      await from.state.apply({ op: "set_list", list: "shopping", items: ["Mjölk"] }, "2026-12-09");
      const options = { label: "Köket", wakeTimes: ["07:00"], lowBatteryMv: 4400, downloadUrl: "https://frame.example/frame.bmp" };
      await from.call("PUT", "frames", { name: "kitchen", options });
      const response = await from.call("GET", "export");
      expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="frame-2026-12-09.json"');
      const text = await response.text();
      // An old file must not send a frame to another address.
      expect(text).not.toMatch(/downloadUrl/);

      const to = setup();
      await to.state.apply({ op: "remove_frame", frame: "hall" }, "2026-12-09");
      const r = await to.call("POST", "import", JSON.parse(text));
      expect(r.status).toBe(200);
      const { state, lost } = (await r.json()) as { state: EditorState; lost: number };
      expect(lost).toBe(1);
      expect(JSON.stringify(state)).not.toMatch(/\.ics/);
      expect(state.frames.map((f) => f.label).sort()).toEqual(["Köket", "hall"]);
      const [then, now] = [await from.state.get(), await to.state.get()];
      expect(now.settings).toEqual(then.settings);
      expect(now.lists).toEqual(then.lists);
      expect(now.frames.kitchen).toMatchObject({ wakeTimes: ["07:00"], layouts: { portrait: TODAY } });
      expect(now.frames.kitchen.layouts.portrait).not.toHaveProperty("background");

      // Back where it came from, the photo and the new address are still there.
      const back = (await (await from.call("POST", "import", JSON.parse(text))).json()) as { lost: number };
      expect(back.lost).toBe(0);
      const again = await from.state.get();
      expect(again.frames).toEqual(then.frames);
      expect(again.settings).toEqual(then.settings);
    });

    it("leaves alone the frames the file does not have", async () => {
      const { call, state } = setup();
      const file = await exported(call);
      delete file.frames.hall;
      expect((await call("POST", "import", file)).status).toBe(200);
      expect(Object.keys((await state.get()).frames)).toEqual(["kitchen", "hall"]);
    });

    it("changes nothing when something in the file is wrong, and does not repeat an address", async () => {
      const { call, state } = setup();
      const good = await exported(call);
      const { kitchen } = good.frames;
      const calendar = { id: "c9", name: "New", color: "red", url: "ftp://calendar.example/SECRET" };
      for (const bad of [
        "nonsense",
        [],
        { ...good, version: 2 },
        { ...good, extra: 1 },
        { ...good, settings: { ...good.settings, calendars: [calendar] } },
        { ...good, settings: { ...good.settings, sources: { electricity: { area: "SE9" } } } },
        { ...good, frames: { "a:b": kitchen } },
        { ...good, frames: { kitchen: { ...kitchen, model: "9" } } },
        { ...good, frames: { kitchen: { ...kitchen, downloadUrl: "https://x.example/frame.bmp" } } },
        { ...good, frames: { kitchen: { ...kitchen, layouts: { portrait: { rows: [] } } } } },
        { ...good, frames: { kitchen: { ...kitchen, layouts: { portrait: SEVEN.portrait } } } },
        { ...good, frames: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, kitchen])) },
        JSON.parse(`{"version":1,"frames":{"__proto__":${JSON.stringify(kitchen)}}}`),
      ]) {
        const r = await call("POST", "import", bad);
        expect(r.status, JSON.stringify(bad).slice(0, 80)).toBe(422);
        expect(await r.text()).not.toMatch(/SECRET/);
      }
      expect((await state.get()).rev).toBe(0);
    });
  });

  it.each([
    ["portrait", 1200, 1600],
    ["landscape", 1600, 1200],
    ["7-portrait", 480, 800],
    ["7-landscape", 800, 480],
  ])("draws a layout in the frame's own pixels, the way it stands (%s)", async (key, width, height) => {
    const png = new Uint8Array(
      await (
        await setup().call("POST", "preview", { frame: key.startsWith("7") ? "hall" : "kitchen", layout: BUNDLED[key] })
      ).arrayBuffer(),
    );
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([width, height]);
  });

  it("does not search for a place by less than two letters", async () => {
    const { call, fetched } = setup();
    for (const bad of [undefined, {}, { name: " a " }]) expect((await call("POST", "places", bad)).status).toBe(400);
    expect(fetched()).toBe(0);
  });

  it("gives a new text something to say", () => {
    const w: AnyWidget = make("text");
    expect(w).toMatchObject({ type: "text", text: "Your text", box: true, ink: "black" });
  });
});
