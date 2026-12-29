import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { withWidgetReference } from "../scripts/layout-docs";
import { loadNodeAssets } from "../scripts/node-assets";
import { parseConfig } from "../src/config";
import { Code, HEIGHT, WIDTH } from "../src/device/spec";
import { DEFAULT_LAYOUT, resolveLayout } from "../src/layout/default";
import { place } from "../src/layout/engine";
import { layoutJsonSchema, parseLayout, widgets } from "../src/layout/schema";
import { renderDashboard } from "../src/pipeline";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";

const assets = loadNodeAssets();
const config = parseConfig(FIXTURE_CONFIG);
const agent: BoardState = { ...emptyState(), ...JSON.parse(readFileSync("fixtures/agent.json", "utf8")) };
const files = ["layout.json", ...readdirSync("layouts").map((f) => `layouts/${f}`)];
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
      expect(r.codes.length).toBe(WIDTH * HEIGHT);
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

describe("every widget", () => {
  const all = {
    margin: 40,
    gap: 16,
    rows: [
      { height: 300, bleed: true, widgets: [{ type: "scene" }] },
      { height: 90, widgets: [{ type: "date" }, { type: "sun" }, { type: "countdown" }] },
      { height: 300, widgets: [{ type: "weather" }, { type: "forecast" }] },
      { height: 130, widgets: [{ type: "hours", icons: true }] },
      { height: "fill", widgets: [{ type: "people" }] },
      { height: 150, widgets: [{ type: "upcoming" }, { type: "notes" }, { type: "list" }] },
      { height: 150, widgets: [{ type: "meals" }, { type: "electricity" }, { type: "text", text: "Hej" }] },
    ],
  };

  it("is used in this test", () => {
    const used = new Set(all.rows.flatMap((r) => r.widgets.map((w) => w.type)));
    expect([...used].sort()).toEqual(Object.keys(widgets).sort());
  });

  it("draws with data", async () => {
    const r = await renderDashboard(
      { config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets, state: new MemoryStateStore(agent) },
      { layout: all },
    );
    expect(r.layoutProblems).toEqual([]);
  });

  it("draws its empty state when every source is down and nothing is configured", async () => {
    const down: typeof fetch = async () => new Response("down", { status: 503 });
    for (const cfg of [config, parseConfig({ TIMEZONE: "Europe/Stockholm" })]) {
      const r = await renderDashboard({ config: cfg, now: FIXTURE_NOW, store: new MemoryStore(), fetch: down, assets }, { layout: all });
      expect(r.codes.length).toBe(WIDTH * HEIGHT);
    }
  });
});

describe("the hours band", () => {
  const layout = { margin: 0, gap: 0, rows: [{ height: 1600, bleed: true, widgets: [{ type: "hours", icons: false }] }] };
  /** The colour of the band along its top edge, from left to right, repeats removed. */
  const skyAt = async (now: string) => {
    const r = await renderDashboard({ config, now: new Date(now), store: new MemoryStore(), fetch: fixtureFetch, assets }, { layout });
    return [...r.codes.slice(0, WIDTH)].filter((c, i, all) => c !== all[i - 1]);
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
        { height: 400, bleed: true, widgets: [{ type: "scene" }] },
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

  it("falls back to the bundled layout when a stored one is broken", () => {
    const r = resolveLayout({ rows: "nope" });
    expect(r.layout).toBe(DEFAULT_LAYOUT);
    expect(r.custom).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
  });
});
