import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-wasm";
import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { quantize } from "../src/device/quantize";
import { widgets } from "../src/layout/schema";
import { renderDashboard } from "../src/pipeline";
import { dropMasks } from "../src/render/renderer";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";

const assets = loadNodeAssets();
const config = fixtureConfig();
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const agent: BoardState = { ...emptyState(), ...json("fixtures/agent.json") };

const long = "Ett mycket långt ord som absolut inte får plats på raden och måste klippas av";
const crowded: BoardState = {
  ...agent,
  notes: Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, text: `${i} ${long}`, ...(i % 3 === 0 ? { person: "Alva" } : {}) })),
  lists: { shopping: { title: long, items: Array.from({ length: 30 }, (_, i) => `${i} ${long}`) } },
  meals: Object.fromEntries(["09", "10", "11", "12", "13"].map((d) => [`2026-12-${d}`, long])),
  countdowns: [{ id: "x", title: long, date: "2026-12-24" }],
};

// Every widget at once, in boxes too small for it, so that everything has to be clipped.
const cramped = {
  margin: 40,
  gap: 16,
  rows: [
    { height: 110, bleed: true, widgets: [{ type: "dayline" }] },
    { height: 90, widgets: [{ type: "date" }, { type: "sun" }, { type: "countdown" }] },
    { height: 220, widgets: [{ type: "weather" }, { type: "forecast" }] },
    { height: 130, widgets: [{ type: "hours", icons: true }] },
    { height: "fill", widgets: [{ type: "people" }] },
    { height: 120, widgets: [{ type: "upcoming" }, { type: "notes" }, { type: "list" }] },
    {
      height: 100,
      widgets: ["Sam", long.slice(0, 30)].map((name) => ({ type: "birthdays", who: [name] })),
    },
    {
      height: 120,
      widgets: [
        { type: "meals" },
        { type: "electricity" },
        { type: "text", text: long },
        { type: "quote" },
        { type: "space" },
        { type: "qr" },
      ],
    },
  ],
};

/** The panel codes with satori's masks left in. */
function drawAsIs(svg: string): Uint8Array {
  const img = new Resvg(svg, { fitTo: { mode: "original" }, background: "#ffffff" }).render();
  return quantize(img.pixels, 1200 * 1600);
}

describe("text from outside", () => {
  it("is drawn, and never becomes part of the SVG, in any widget", async () => {
    const hostile = `</path></svg><script>EVIL</script>"'><image href="https://evil.example/x"/>`;
    const state: BoardState = {
      ...emptyState(),
      notes: [
        { id: "a", text: hostile },
        { id: "b", text: hostile, person: "Alva" },
      ],
      lists: { shopping: { title: hostile, items: [hostile] } },
      meals: { "2026-12-09": hostile },
      countdowns: [{ id: "x", title: hostile, date: "2026-12-24" }],
    };
    const fetch: typeof globalThis.fetch = async (...a) => {
      const res = await fixtureFetch(...a);
      if (!String(a[0]).endsWith(".ics")) return res;
      return new Response((await res.text()).replace(/^SUMMARY:.*$/gm, () => `SUMMARY:${hostile.replaceAll(";", "\\;")}`));
    };
    const own: Record<string, object> = { text: { text: hostile.slice(0, 80) } };
    const rows = Object.keys(widgets)
      .filter((type) => type !== "space")
      .map((type) => ({ height: type === "qr" ? 320 : 88, widgets: [{ type, ...own[type] }] }));
    const board = (r: typeof rows) => ({ margin: 0, gap: 0, rows: r });
    const people = {
      ...config,
      networks: [{ id: "w1", name: hostile, password: hostile }],
      people: config.people.map((p) => (p.name === "Maja" ? { ...p, name: hostile, birthday: "2018-12-09" } : p)),
    };
    for (const part of [rows.slice(0, 9), rows.slice(9), [{ height: 1400, widgets: [{ type: "people" }] }]]) {
      const ctx = { config: people, now: FIXTURE_NOW, store: new MemoryStore(), fetch, assets, state: new MemoryStateStore(state) };
      const { svg, layoutProblems } = await renderDashboard(ctx, { layout: board(part) });
      expect(layoutProblems).toEqual([]);
      expect(svg).not.toMatch(/EVIL|evil\.example|<script|<text/);
    }
  });
});

describe("dropMasks", () => {
  it("is tried on every widget below", () => {
    const used = new Set(cramped.rows.flatMap((r) => r.widgets.map((w) => w.type)));
    expect([...used].sort()).toEqual(Object.keys(widgets).sort());
  });

  const evening = new Date("2026-12-09T19:30:00Z");
  it.each([
    ["standard", json("layouts/standard/portrait.json"), agent, FIXTURE_NOW],
    ["standard, evening", json("layouts/standard/portrait.json"), agent, evening],
    ["standard, crowded", json("layouts/standard/portrait.json"), crowded, FIXTURE_NOW],
    ["today", json("layouts/today.json"), agent, FIXTURE_NOW],
    ["today, evening", json("layouts/today.json"), agent, evening],
    ["kitchen", json("layouts/kitchen.json"), agent, FIXTURE_NOW],
    ["kitchen, crowded", json("layouts/kitchen.json"), crowded, FIXTURE_NOW],
    ["minimal", json("layouts/minimal.json"), agent, FIXTURE_NOW],
    ["every widget, cramped", cramped, crowded, FIXTURE_NOW],
  ])("does not change a pixel: %s", async (_name, layout, state, now) => {
    const r = await renderDashboard(
      {
        config: { ...config, people: [...config.people, { name: long.slice(0, 30), birthday: "2018-12-09" }] },
        now,
        store: new MemoryStore(),
        fetch: fixtureFetch,
        assets,
        state: new MemoryStateStore(state),
      },
      { layout },
    );
    expect(dropMasks(r.svg)).not.toBe(r.svg);
    const before = drawAsIs(r.svg);
    let different = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== r.codes[i]) different++;
    expect(different).toBe(0);
  });
});
