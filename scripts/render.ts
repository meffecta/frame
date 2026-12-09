/**
 * Render the dashboard locally, no Worker needed.
 *
 *   pnpm render                    # offline: fixtures/ data, fixed clock
 *   pnpm render --now 2026-12-09T20:00:00Z
 *   pnpm render --live             # real sources, config from .dev.vars
 *
 * Writes out/frame.bmp (what the frame gets), out/preview.png (approximate
 * panel colours), out/preview-device.png (pure palette) and out/layout.svg.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { parseConfig, type RawConfig } from "../src/config";
import { encodePreviewPng } from "../src/device/png";
import { HEIGHT, WIDTH } from "../src/device/spec";
import { renderDashboard } from "../src/pipeline";
import { MemoryStore } from "../src/store";
import { loadNodeAssets } from "./node-assets";

const { values } = parseArgs({
  options: {
    live: { type: "boolean", default: false },
    now: { type: "string" },
    out: { type: "string", default: "out" },
    battery: { type: "string" },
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

const result = await renderDashboard({
  config,
  now,
  store,
  fetch: values.live ? fetch : fixtureFetch,
  assets: loadNodeAssets(),
});

mkdirSync(values.out!, { recursive: true });
writeFileSync(`${values.out}/frame.bmp`, result.bmp);
writeFileSync(`${values.out}/preview.png`, await encodePreviewPng(result.codes, WIDTH, HEIGHT, "panel"));
writeFileSync(`${values.out}/preview-device.png`, await encodePreviewPng(result.codes, WIDTH, HEIGHT, "device"));

console.log(
  JSON.stringify(
    { now: now.toISOString(), etag: result.etag, renderMs: result.renderMs, sources: result.sources, problems: config.problems },
    null,
    2,
  ),
);
console.log(`wrote ${values.out}/frame.bmp, preview.png, preview-device.png`);
