import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { FontName, RenderAssets } from "../src/render/renderer";

/** The same wasm and fonts the Worker bundles (src/worker/assets.ts), read from node_modules. */
export function loadNodeAssets(): RenderAssets {
  const require = createRequire(import.meta.url);
  const read = (spec: string) => readFileSync(require.resolve(spec));
  const font = (name: FontName, weight: 300 | 400 | 500 | 600 | 700) => {
    const family = name.toLowerCase();
    const buf = read(`@fontsource/${family}/files/${family}-latin-${weight}-normal.woff`);
    return { name, weight, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  };
  return {
    yogaWasm: read("satori/yoga.wasm"),
    resvgWasm: read("@resvg/resvg-wasm/index_bg.wasm"),
    fonts: [
      font("Jost", 300),
      font("Jost", 400),
      font("Jost", 500),
      font("Jost", 600),
      font("Jost", 700),
      font("Inter", 300),
      font("Inter", 400),
      font("Inter", 500),
      font("Inter", 600),
      font("Inter", 700),
    ],
  };
}
