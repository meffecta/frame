/**
 * Render the dashboard locally, no Worker needed.
 *
 *   pnpm render                              # offline: fixtures/ data, fixed clock
 *   pnpm render --now 2026-12-09T20:00:00Z
 *   pnpm render --layout layouts/minimal.json
 *   pnpm render --layout layouts/standard/landscape.json   # the frame on its side
 *   pnpm render --state fixtures/agent.json  # notes, lists, meals (default offline); --state none for an empty board
 *   pnpm render --content frame-2026-12-09.json   # real sources, with a file exported in the editor (git-ignored)
 *
 * Writes out/frame.bmp (what the frame gets), out/preview.png (approximate
 * panel colours) and out/preview-device.png (pure palette).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { configFor } from "../src/config";
import { encodePreviewPng } from "../src/device/png";
import { fromBackup } from "../src/editor/backup";
import { FIRST } from "../src/frames";
import { parseLayout } from "../src/layout/schema";
import { keysOf, renderDashboard } from "../src/pipeline";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { loadNodeAssets } from "./node-assets";

const { values } = parseArgs({
  options: {
    content: { type: "string" },
    now: { type: "string" },
    out: { type: "string", default: "out" },
    name: { type: "string", default: "preview" },
    battery: { type: "string" },
    layout: { type: "string" },
    state: { type: "string" },
  },
});

/** A file exported in the editor. */
function exported(path: string): BoardState {
  try {
    return { ...emptyState(), ...fromBackup(JSON.parse(readFileSync(path, "utf8")), emptyState(), []).content, frames: {} };
  } catch (e) {
    console.error(`${path}: ${(e as Error).message}`);
    process.exit(1);
  }
}

const own = values.content === undefined ? undefined : exported(values.content);
const live = own !== undefined;
const config = own ? configFor(own.settings, process.env) : fixtureConfig();
const now = values.now ? new Date(values.now) : live ? new Date() : FIXTURE_NOW;
const store = new MemoryStore();
if (values.battery) {
  await store.put(keysOf(FIRST).telemetry, JSON.stringify({ receivedAt: now.toISOString(), batteryMv: Number(values.battery) }));
}

const statePath = values.state ?? (live ? undefined : "fixtures/agent.json");
const state: BoardState = {
  ...(own ?? emptyState()),
  ...(statePath && statePath !== "none" ? JSON.parse(readFileSync(statePath, "utf8")) : {}),
};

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
  { config, now, store, fetch: live ? fetch : fixtureFetch, assets: loadNodeAssets(), state: new MemoryStateStore(state) },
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
