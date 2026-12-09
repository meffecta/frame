/**
 * Contact sheet of the weather scene in different conditions, for working on
 * src/render/scene.ts:  pnpm scenes  →  out/scenes.png
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { encodePreviewPng } from "../src/device/png";
import { quantize } from "../src/device/quantize";
import { type SceneModel, sceneSvg } from "../src/render/scene";
import { loadNodeAssets } from "./node-assets";

const base: SceneModel = { night: false, clouds: 0, thunder: false, fog: false, snow: false, flag: false };
const variants: SceneModel[] = [
  { ...base, sun: { progress: 0.5, altitude: 48 } },
  { ...base, sun: { progress: 0.75, altitude: 6 }, clouds: 2, snow: true, flag: true },
  { ...base, sun: { progress: 0.3, altitude: 30 }, clouds: 2, precip: { kind: "rain", amount: 2 } },
  { ...base, clouds: 3, precip: { kind: "rain", amount: 3 }, thunder: true },
  { ...base, clouds: 3, precip: { kind: "snow", amount: 2 }, snow: true },
  { ...base, sun: { progress: 0.2, altitude: 14 }, clouds: 2, fog: true },
  { ...base, night: true, moon: 0.08, clouds: 1 },
  { ...base, night: true, moon: 0.42, clouds: 0, snow: true, flag: true },
  { ...base, night: true, moon: 0.7, clouds: 2, precip: { kind: "snow", amount: 1 }, snow: true },
  { ...base, night: true, clouds: 3, precip: { kind: "rain", amount: 2 } },
];

const W = 1200;
const H = 440;
const cols = 2;
const rows = Math.ceil(variants.length / cols);
const gap = 12;
const sheetW = cols * W + (cols + 1) * gap;
const sheetH = rows * H + (rows + 1) * gap;
const cells = variants.map((v, i) => {
  const x = gap + (i % cols) * (W + gap);
  const y = gap + Math.floor(i / cols) * (H + gap);
  return sceneSvg(v, W, H).replace("<svg ", `<svg x="${x}" y="${y}" `);
});
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}"><rect width="100%" height="100%" fill="#fff"/>${cells.join("")}</svg>`;

await initWasm(loadNodeAssets().resvgWasm as never);
const img = new Resvg(sheet, { fitTo: { mode: "original" } }).render();
const codes = quantize(img.pixels, img.width * img.height);
mkdirSync("out", { recursive: true });
writeFileSync("out/scenes.png", await encodePreviewPng(codes, img.width, img.height, "panel"));
console.log(`wrote out/scenes.png (${img.width}x${img.height})`);
