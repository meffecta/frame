import { initWasm, Resvg } from "@resvg/resvg-wasm";
import satori, { init as initSatori } from "satori/standalone";
import { quantize } from "../device/quantize";
import { HEIGHT, WIDTH } from "../device/spec";

/**
 * JSX → SVG (satori, flexbox layout via yoga wasm) → RGBA (resvg wasm) →
 * panel codes (quantize). Wasm modules and fonts are injected because the
 * Worker imports them as modules while Node scripts read them from disk.
 */
export type FontName = "Jost" | "Inter";

export interface RenderAssets {
  yogaWasm: WebAssembly.Module | BufferSource;
  resvgWasm: WebAssembly.Module | BufferSource;
  fonts: { name: FontName; weight: 300 | 400 | 500 | 600 | 700; data: ArrayBuffer }[];
}

let ready: Promise<void> | undefined;

function init(assets: RenderAssets): Promise<void> {
  ready ??= Promise.all([initSatori(assets.yogaWasm as never), initWasm(assets.resvgWasm as never)]).then(() => undefined);
  return ready;
}

export async function renderSvg(node: unknown, assets: RenderAssets): Promise<string> {
  await init(assets);
  return satori(node as never, {
    width: WIDTH,
    height: HEIGHT,
    fonts: assets.fonts.map((f) => ({ name: f.name, data: f.data, weight: f.weight, style: "normal" as const })),
  });
}

/**
 * Satori puts a mask on every box, on top of the clip path that already does
 * the clipping. Each one makes resvg draw to a separate canvas, which is most
 * of the time a render takes, and the pixels come out the same without them
 * (test/renderer.test.ts). A widget must therefore not use `maskImage`.
 */
export function dropMasks(svg: string): string {
  return svg.replace(/ mask="url\([^)]*\)"/g, "");
}

/** Draw an SVG from `renderSvg` as one panel code per pixel (row-major, WIDTH x HEIGHT). */
export async function rasterize(svg: string, assets: RenderAssets): Promise<Uint8Array> {
  await init(assets);
  const resvg = new Resvg(dropMasks(svg), { fitTo: { mode: "original" }, background: "#ffffff" });
  const img = resvg.render();
  try {
    if (img.width !== WIDTH || img.height !== HEIGHT) throw new Error(`rendered ${img.width}x${img.height}, expected ${WIDTH}x${HEIGHT}`);
    return quantize(img.pixels, WIDTH * HEIGHT);
  } finally {
    img.free();
    resvg.free();
  }
}
