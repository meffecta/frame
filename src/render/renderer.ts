import { initWasm, Resvg } from "@resvg/resvg-wasm";
import satori, { init as initSatori } from "satori/standalone";
import { quantize } from "../device/quantize";
import type { Size } from "../device/spec";
import type { FontName } from "./fonts";
import { type Area, invert, quantizeOpen } from "./ground";

/**
 * JSX → SVG (satori, flexbox layout via yoga wasm) → RGBA (resvg wasm) →
 * panel codes (quantize). Wasm modules and fonts are injected because the
 * Worker imports them as modules while Node scripts read them from disk.
 */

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

export async function renderSvg(node: unknown, assets: RenderAssets, { width, height }: Size): Promise<string> {
  await init(assets);
  return satori(node as never, {
    width,
    height,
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

/** What is behind the widgets, and whether there is a photo to leave room for. */
export interface Ground {
  /** In panel pixels. The SVG is in layout pixels, and drawn to this size. */
  size: Size;
  areas: Area[];
  photo: boolean;
  /** How much of the photo a see-through box hides, in percent. */
  cover: number;
}

/**
 * Draw an SVG from `renderSvg` as one panel code per pixel (row-major,
 * as it is read). With a photo behind, its pixels are OPEN (`fillOpen`).
 */
export async function rasterize(svg: string, assets: RenderAssets, { size, areas, photo }: Ground): Promise<Uint8Array> {
  await init(assets);
  const resvg = new Resvg(dropMasks(svg), { fitTo: { mode: "width", value: size.width }, ...(photo ? {} : { background: "#ffffff" }) });
  const img = resvg.render();
  try {
    const { width, height } = size;
    if (img.width !== width || img.height !== height) throw new Error(`rendered ${img.width}x${img.height}, expected ${width}x${height}`);
    if (photo) return quantizeOpen(img.pixels, areas, size);
    const codes = quantize(img.pixels, width * height);
    invert(codes, areas, size);
    return codes;
  } finally {
    img.free();
    resvg.free();
  }
}
