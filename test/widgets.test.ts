import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fit } from "../editor/model";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { photoBytes, saveBackground } from "../src/backgrounds";
import { parseConfig } from "../src/config";
import { BOARDS, Code } from "../src/device/spec";
import { GROUPS, type Widget } from "../src/kit/widget";
import { place } from "../src/layout/engine";
import { parseLayout } from "../src/layout/schema";
import { type PipelineContext, renderDashboard } from "../src/pipeline";
import { FONTS } from "../src/render/fonts";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { allSources, fresh, widgets } from "../src/widgets/index";

/** What holds for every widget and every source, whoever wrote it. A new one is tested by being in the list. */

const assets = loadNodeAssets();
const config = parseConfig({ ...FIXTURE_CONFIG, API_TOKEN: "0123456789abcdef0123" });
const agent: BoardState = { ...emptyState(), ...JSON.parse(readFileSync("fixtures/agent.json", "utf8")) };
const down: typeof fetch = async () => new Response("down", { status: 503 });
const world = (over: Partial<PipelineContext> = {}): PipelineContext => ({
  config,
  now: FIXTURE_NOW,
  store: new MemoryStore(),
  fetch: fixtureFetch,
  assets,
  state: new MemoryStateStore(agent),
  ...over,
});
const panel = new Set<number>(Object.values(Code));
/** A board with the widget in the row it gets in the editor, and free space below. */
const alone = (w: Widget, more: object = {}) => ({
  rows: [
    { ...w.row, widgets: [fresh(w)] },
    { height: "fill", widgets: [{ type: "space" }] },
  ],
  ...more,
});

describe("the definitions", () => {
  it("have names of their own", () => {
    for (const names of [widgets.map((w) => w.type), widgets.map((w) => w.name), allSources().map((s) => s.id)]) {
      expect(new Set(names).size).toBe(names.length);
    }
    for (const id of [...widgets.map((w) => w.type), ...allSources().map((s) => s.id)]) expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it.each(widgets.map((w) => [w.type, w] as const))("%s says what it is and what its options do", (_, w) => {
    expect(GROUPS).toContain(w.group);
    expect(w.name).toMatch(/^[A-Z]/);
    expect(w.description).toMatch(/\.$/);
    for (const [key, option] of Object.entries(w.schema.shape)) {
      if (key !== "type") expect((option as { description?: string }).description, key).toBeTruthy();
    }
  });

  it.each(allSources().map((s) => [s.id, s] as const))(
    "the settings of %s are in .dev.vars.example and on the deploy button",
    (_, source) => {
      const example = readFileSync(".dev.vars.example", "utf8");
      const { bindings } = JSON.parse(readFileSync("package.json", "utf8")).cloudflare;
      for (const key of Object.keys(source.settings ?? {})) {
        expect(example).toMatch(new RegExp(`^(# )?${key}=`, "m"));
        expect(bindings).toHaveProperty(key);
      }
    },
  );
});

describe.each(widgets.map((w) => [w.type, w] as const))("%s", (_, w) => {
  const draw = async (layout: object, over: Partial<PipelineContext> = {}) => {
    const { layout: parsed, problems } = parseLayout(layout);
    expect(problems).toEqual([]);
    expect(place(parsed!).problems).toEqual([]);
    const r = await renderDashboard(world(over), { layout });
    expect(r.layoutProblems).toEqual([]);
    for (const c of new Set(r.codes)) expect(panel).toContain(c);
    return r;
  };

  it("draws on every frame, whichever way it stands", async () => {
    for (const board of BOARDS) {
      // On a low board the editor makes the row lower too.
      const r = await draw(fit(parseLayout(alone(w, board)).layout!));
      if (w.surface !== "clear") expect(r.codes.some((c) => c !== Code.white)).toBe(true);
    }
  });

  it("draws when nothing can be fetched, and when nothing is set up", async () => {
    await draw(alone(w), { fetch: down });
    await draw(alone(w), { config: parseConfig({ TIMEZONE: "Europe/Stockholm" }), state: undefined });
  });

  it("draws in a box that is far too small", async () => {
    const six = [fresh(w), ...Array.from({ length: 5 }, () => ({ type: "text", text: "x" }))];
    await draw({ rows: [{ height: 40, widgets: six }] });
  });

  it("draws on a photo, with and without a box", async () => {
    const store = new MemoryStore();
    const board = { frame: "L", orientation: "portrait" } as const;
    const background = await saveBackground(store, {
      pixels: new Uint8Array(photoBytes(board)).fill((Code.green << 4) | Code.green),
      source: new Uint8Array([0xff, 0xd8]),
      edit: { zoom: 1, x: 0.5, y: 0.5, fade: 0, contrast: 1, colour: 1 },
      board,
    });
    const bare = w.surface === "paper" ? [{}, { box: false }, { box: false, ink: "white" }] : [{}];
    for (const o of bare) {
      const rows = [
        { ...w.row, widgets: [{ ...fresh(w), ...o }] },
        { height: "fill", widgets: [{ type: "space" }] },
      ];
      const { codes } = await draw({ background, rows }, { store });
      expect(codes.includes(Code.green)).toBe(true);
    }
  });
});

describe("a note for one person", () => {
  const svg = async (...types: string[]) => {
    const state = new MemoryStateStore({ ...emptyState(), notes: [{ id: "n1", text: "Ring", person: "Maja" }] });
    const rows = types.map((type) => ({ height: 700, widgets: [{ type }] }));
    // The text is drawn as outlines, so boards are compared instead of read.
    const board = async (over: Partial<PipelineContext>) => (await renderDashboard(world(over), { layout: { rows } })).svg;
    return { with: await board({ state }), without: await board({ state: undefined }) };
  };

  it("is somewhere on the board, whichever of the two widgets it has", async () => {
    for (const types of [["people"], ["notes"], ["people", "notes"]]) {
      const r = await svg(...types);
      expect(r.with, types.join()).not.toBe(r.without);
    }
  });
});

describe("large type", () => {
  /** The same weather everywhere, at this temperature. */
  const at =
    (degrees: number): typeof fetch =>
    async (input, init) => {
      const res = await fixtureFetch(input, init);
      if (!String(input instanceof Request ? input.url : input).includes("api.met.no")) return res;
      return new Response((await res.text()).replace(/"air_temperature":-?[\d.]+/g, `"air_temperature":${degrees}`), res);
    };
  const MARGIN = 40;

  it.each(
    FONTS.flatMap((font) =>
      [2, 7, 14, -17].flatMap((degrees) => [[font, degrees, "low", 256] as const, [font, degrees, "high", 420] as const]),
    ),
  )("is whole at the right edge: %s, %i°, in a %s box", async (font, degrees, _, height) => {
    const layout = {
      margin: MARGIN,
      theme: { font },
      rows: [
        { height, widgets: [{ type: "weather", align: "right" }] },
        { height: "fill", widgets: [{ type: "space" }] },
      ],
    };
    const { codes, width, layoutProblems } = await renderDashboard(world({ fetch: at(degrees) }), { layout });
    expect(layoutProblems).toEqual([]);
    const ink = (x: number) => {
      let n = 0;
      for (let y = MARGIN; y < MARGIN + height; y++) if (codes[y * width + x] !== Code.white) n++;
      return n;
    };
    // A round letter that is cut leaves a long straight edge, a whole one touches the last column with a few pixels at most.
    expect(ink(width - MARGIN - 1)).toBeLessThan(6);
    expect(ink(width - MARGIN)).toBe(0);
  });
});

describe("a countdown", () => {
  const agents = { ...emptyState(), countdowns: [{ id: "x", title: "Sportlov", date: "2026-12-12" }] };
  // The text is drawn as outlines, so boards are compared instead of read.
  const svg = async (options: object, countdowns = false) => {
    const layout = { rows: [{ height: 190, widgets: [{ type: "countdown", ...options }] }] };
    const r = await renderDashboard(world({ state: new MemoryStateStore(countdowns ? agents : emptyState()) }), { layout });
    expect(r.layoutProblems).toEqual([]);
    return r.svg;
  };

  it("counts to the date in its options, and then to no other", async () => {
    const own = await svg({ title: "Julafton", date: "2026-12-24" });
    expect(own).not.toBe(await svg({}));
    expect(own).not.toBe(await svg({ title: "Julafton", date: "2026-12-25" }));
    expect(await svg({ title: "Julafton", date: "2026-12-24" }, true)).toBe(own);
    // Agents' countdown looks just the same as one of its own.
    expect(await svg({}, true)).toBe(await svg({ title: "Sportlov", date: "2026-12-12" }));
  });

  it("writes the date out when the occasion has no name", async () => {
    expect(await svg({ date: "2026-12-24" })).toBe(await svg({ title: "torsdag 24 december", date: "2026-12-24" }));
  });

  it("shows the day itself, and nothing once it has passed", async () => {
    const nothing = await svg({});
    expect(await svg({ title: "Idag", date: "2026-12-09" })).not.toBe(nothing);
    expect(await svg({ title: "Igår", date: "2026-12-08" }, true)).toBe(nothing);
  });

  it("takes only real dates", () => {
    const { problems } = parseLayout({ rows: [{ height: 190, widgets: [{ type: "countdown", date: "2026-02-30" }] }] });
    expect(problems).toHaveLength(1);
  });
});

describe("everyone's day", () => {
  it.each(FONTS)("has tomorrow's temperatures on the same line as the date, in %s", async (font) => {
    const layout = { margin: 64, theme: { font }, rows: [{ height: "fill", widgets: [{ type: "people" }] }] };
    const { codes, width } = await renderDashboard(world(), { layout });
    /** The lowest row with ink above the first rule, between two columns. */
    const foot = (from: number, to: number) => {
      for (let y = 64 + 38; y > 64; y--) for (let x = from; x < to; x++) if (codes[y * width + x] === Code.black) return y;
      return 0;
    };
    const date = foot(825, 940); // "tors 10 dec"
    expect(date).toBeGreaterThan(64);
    expect(Math.abs(foot(1100, 1136) - date)).toBeLessThanOrEqual(1); // "−4°"
  });
});
