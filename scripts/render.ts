/**
 * Render the dashboard locally, no Worker needed.
 *
 *   pnpm render                              # offline: fixtures/ data, fixed clock
 *   pnpm render --now 2026-12-09T20:00:00Z
 *   pnpm render --layout layouts/minimal.json
 *   pnpm render --layout layout-landscape.json   # the frame on its side
 *   pnpm render --state fixtures/agent.json  # notes, lists, meals (default offline); --state none for an empty board
 *   pnpm render --live                       # real sources, config from .dev.vars
 *
 * Writes out/frame.bmp (what the frame gets), out/preview.png (approximate
 * panel colours) and out/preview-device.png (pure palette).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { parseConfig, type RawConfig } from "../src/config";
import { encodePreviewPng } from "../src/device/png";
import { parseLayout } from "../src/layout/schema";
import { renderDashboard } from "../src/pipeline";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { loadNodeAssets } from "./node-assets";

const { values } = parseArgs({
  options: {
    live: { type: "boolean", default: false },
    now: { type: "string" },
    out: { type: "string", default: "out" },
    name: { type: "string", default: "preview" },
    battery: { type: "string" },
    layout: { type: "string" },
    state: { type: "string" },
  },
});

function readDevVars(): RawConfig {
  if (!existsSync(".dev.vars")) throw new Error("--live needs a .dev.vars file (copy .dev.vars.example)");
  const vars: Record<string, string> = {};
  for (const line of readFileSync(".dev.vars", "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) vars[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return vars;
}

const raw = values.live ? readDevVars() : FIXTURE_CONFIG;
const config = parseConfig(raw);
const now = values.now ? new Date(values.now) : values.live ? new Date() : FIXTURE_NOW;
const store = new MemoryStore();
if (values.battery) {
  await store.put("device:telemetry", JSON.stringify({ receivedAt: now.toISOString(), batteryMv: Number(values.battery) }));
}

const statePath = values.state ?? (values.live ? "none" : "fixtures/agent.json");
const state: BoardState = statePath === "none" ? emptyState() : { ...emptyState(), ...JSON.parse(readFileSync(statePath, "utf8")) };

let layout: unknown;
if (values.layout) {
  layout = JSON.parse(readFileSync(values.layout, "utf8"));
  const parsed = parseLayout(layout);
  if (!parsed.layout) {
    console.error(`${values.layout} is not a valid layout:\n  ${parsed.problems.join("\n  ")}`);
    process.exit(1);
  }
}

const result = await renderDashboard(
  { config, now, store, fetch: values.live ? fetch : fixtureFetch, assets: loadNodeAssets(), state: new MemoryStateStore(state) },
  { layout },
);

mkdirSync(values.out!, { recursive: true });
const base = `${values.out}/${values.name}`;
if (values.name === "preview") writeFileSync(`${values.out}/frame.bmp`, result.bmp);
writeFileSync(`${base}.png`, await encodePreviewPng(result.codes, result.width, result.height, "panel"));
writeFileSync(`${base}-device.png`, await encodePreviewPng(result.codes, result.width, result.height, "device"));

console.log(
  JSON.stringify(
    {
      now: now.toISOString(),
      etag: result.etag,
      renderMs: result.renderMs,
      layout: result.layout,
      sources: result.sources,
      problems: [...config.problems, ...result.layoutProblems],
    },
    null,
    2,
  ),
);
console.log(`wrote ${base}.png and ${base}-device.png`);
