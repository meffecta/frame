import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { withWidgetReference } from "../scripts/layout-docs";
import { loadNodeAssets } from "../scripts/node-assets";
import { Code, pixelsOf } from "../src/device/spec";
import { place } from "../src/layout/engine";
import { DEFAULT_LAYOUTS, libraryOf, resolveLayout } from "../src/layout/library";
import { layoutJsonSchema, parseLayout } from "../src/layout/schema";
import { renderDashboard } from "../src/pipeline";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";

const assets = loadNodeAssets();
const config = fixtureConfig();
const agent: BoardState = { ...emptyState(), ...JSON.parse(readFileSync("fixtures/agent.json", "utf8")) };
const files = [
  ...readdirSync("layouts/standard").map((f) => `layouts/standard/${f}`),
  ...readdirSync("layouts")
    .filter((f) => f.endsWith(".json"))
    .map((f) => `layouts/${f}`),
];
const codes = Object.values(Code) as number[];

describe("layout files", () => {
  it("layout.schema.json is what `pnpm schema` would write", () => {
    expect(JSON.parse(readFileSync("layout.schema.json", "utf8"))).toEqual(JSON.parse(JSON.stringify(layoutJsonSchema())));
  });

  it("the widget reference in docs/layout.md is what `pnpm schema` would write", () => {
    const doc = readFileSync("docs/layout.md", "utf8");
    expect(withWidgetReference(doc)).toBe(doc);
  });

  for (const file of files) {
    it(`${file} is valid, fits the panel and renders in panel colours`, async () => {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      const parsed = parseLayout(raw);
      expect(parsed.problems).toEqual([]);
      expect(place(parsed.layout!).problems).toEqual([]);
      const r = await renderDashboard(
        { config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets, state: new MemoryStateStore(agent) },
        { layout: raw },
      );
      expect(r.layoutProblems).toEqual([]);
      const { width, height } = pixelsOf(parsed.layout!);
      expect(r).toMatchObject({ width, height });
      expect(r.codes.length).toBe(width * height);
      for (const c of new Set(r.codes)) expect(codes).toContain(c);
    });
  }

  it("every example in docs/layout.md is a valid layout", () => {
    const blocks = [...readFileSync("docs/layout.md", "utf8").matchAll(/```json\n([\s\S]*?)```/g)]
      .map((m) => m[1])
      .filter((b) => b.includes('"rows"'));
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const parsed = parseLayout(JSON.parse(block));
      expect(parsed.problems, block).toEqual([]);
      expect(place(parsed.layout!).problems, block).toEqual([]);
    }
  });
});

describe("the hours band", () => {
  const layout = { margin: 0, gap: 0, rows: [{ height: 1600, bleed: true, widgets: [{ type: "hours", icons: false }] }] };
  /** The colour of the band along its top edge, from left to right, repeats removed. */
  const skyAt = async (now: string) => {
    const r = await renderDashboard({ config, now: new Date(now), store: new MemoryStore(), fetch: fixtureFetch, assets }, { layout });
    return [...r.codes.slice(0, r.width)].filter((c, i, all) => c !== all[i - 1]);
  };

  it("is blue by day and black by night, and changes once at sunset", async () => {
    expect(await skyAt("2026-12-09T10:20:00Z")).toEqual([Code.blue, Code.black]);
    expect(await skyAt("2026-12-09T16:20:00Z")).toEqual([Code.black]);
  });

  it("turns blue again at tomorrow's sunrise", async () => {
    expect(await skyAt("2026-12-10T00:20:00Z")).toEqual([Code.black, Code.blue]);
  });
});

describe("parseLayout and place", () => {
  it("fills in defaults", () => {
    const { layout } = parseLayout({ rows: [{ height: "fill", widgets: [{ type: "people" }] }] });
    expect(layout).toMatchObject({ margin: 56, gap: 28, theme: { font: "Inter", accent: "red" } });
    expect(layout!.rows[0]).toMatchObject({ bleed: false, rule: false, widgets: [{ type: "people", span: 1 }] });
  });

  it("explains what is wrong", () => {
    expect(parseLayout({ rows: [{ height: 100, widgets: [{ type: "clock" }] }] }).problems[0]).toMatch(/rows\.0\.widgets\.0/);
    expect(parseLayout({ rows: [{ height: 100, widgets: [{ type: "notes", colour: "red" }] }] }).problems.join()).toMatch(/colour/);
    expect(parseLayout({ rows: [] }).problems.length).toBeGreaterThan(0);
  });

  it("splits a row by span and lets a bleed row run edge to edge", () => {
    const { layout } = parseLayout({
      margin: 50,
      gap: 20,
      rows: [
        { height: 400, bleed: true, widgets: [{ type: "hours" }] },
        {
          height: "fill",
          rule: true,
          widgets: [
            { type: "upcoming", span: 3 },
            { type: "notes", span: 2 },
          ],
        },
      ],
    });
    const p = place(layout!);
    expect(p.placed.map((x) => x.rect)).toEqual([
      { x: 0, y: 0, w: 1200, h: 400 },
      { x: 50, y: 420, w: 648, h: 1130 },
      { x: 718, y: 420, w: 432, h: 1130 },
    ]);
    expect(p.rules).toEqual([410]);
    expect(p.problems).toEqual([]);
  });

  it("says when rows do not fit", () => {
    const { layout } = parseLayout({
      rows: [
        { height: 1000, widgets: [{ type: "people" }] },
        { height: 900, widgets: [{ type: "notes" }] },
      ],
    });
    expect(place(layout!).problems[0]).toMatch(/too tall/);
  });

  it("uses the whole of a landscape board", () => {
    const { layout } = parseLayout({ orientation: "landscape", margin: 50, rows: [{ height: "fill", widgets: [{ type: "people" }] }] });
    expect(place(layout!).placed[0].rect).toEqual({ x: 50, y: 50, w: 1500, h: 1100 });
  });

  const L = { frame: "L", orientation: "portrait" } as const;
  it("falls back to the bundled layout when a stored one is broken", () => {
    const r = resolveLayout({ portrait: { rows: "nope" } }, L, "portrait");
    expect(r.layout).toBe(DEFAULT_LAYOUTS.L.portrait);
    expect(r.custom).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it("counts in larger pixels on the small frame, so that the same widgets fit", () => {
    const { layout } = parseLayout({ frame: "7", margin: 50, rows: [{ height: "fill", widgets: [{ type: "people" }] }] });
    expect(place(layout!).placed[0].rect).toEqual({ x: 50, y: 50, w: 500, h: 900 });
  });

  it("keeps the frames and the two ways they can stand apart", () => {
    const custom = { landscape: { orientation: "landscape", name: "Mine", rows: [{ height: "fill", widgets: [{ type: "people" }] }] } };
    expect(resolveLayout(custom, { ...L, orientation: "landscape" }, "landscape")).toMatchObject({
      custom: true,
      layout: { name: "Mine" },
    });
    expect(resolveLayout(custom, L, "portrait")).toEqual({
      id: "portrait",
      custom: false,
      layout: DEFAULT_LAYOUTS.L.portrait,
      problems: [],
    });
    for (const id of ["landscape", "gone"]) {
      const r = resolveLayout(custom, { frame: "7", orientation: "landscape" }, id);
      expect(r).toMatchObject({ custom: false, problems: [expect.any(String)] });
      expect(r.layout).toBe(DEFAULT_LAYOUTS["7"].landscape);
    }
  });

  it("lists the standard ones first, then the rest by name, without what is no longer valid", () => {
    const rows = [{ height: "fill", widgets: [{ type: "people" }] }];
    const all = libraryOf({
      b: { name: "Weekend", rows },
      a: { name: "Morning", rows },
      bad: { rows: "nope" },
      portrait: { name: "Ours", rows },
    });
    expect(all.map((l) => [l.id, l.layout.name, l.standard, l.original])).toEqual([
      ["portrait", "Ours", true, false],
      ["landscape", "Family", true, true],
      ["7-portrait", "Family", true, true],
      ["7-landscape", "Family", true, true],
      ["a", "Morning", false, false],
      ["b", "Weekend", false, false],
    ]);
  });
});
