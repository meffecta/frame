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
