import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { RenderAssets } from "../src/render/renderer";

/** The same wasm and fonts the Worker bundles, read from node_modules. */
export function loadNodeAssets(): RenderAssets {
  const require = createRequire(import.meta.url);
  const read = (spec: string) => readFileSync(require.resolve(spec));
  const font = (weight: 400 | 600 | 700 | 800) => {
    const buf = read(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`);
    return { weight, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  };
  return {
    yogaWasm: read("satori/yoga.wasm"),
    resvgWasm: read("@resvg/resvg-wasm/index_bg.wasm"),
    fonts: [font(400), font(600), font(700), font(800)],
  };
}
