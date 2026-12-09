import inter400 from "@fontsource/inter/files/inter-latin-400-normal.woff";
import inter600 from "@fontsource/inter/files/inter-latin-600-normal.woff";
import inter700 from "@fontsource/inter/files/inter-latin-700-normal.woff";
import inter800 from "@fontsource/inter/files/inter-latin-800-normal.woff";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import yogaWasm from "satori/yoga.wasm";
import type { RenderAssets } from "../render/renderer";

/** Workers cannot compile wasm from bytes at runtime, so the modules are static imports. */
export const workerAssets: RenderAssets = {
  yogaWasm,
  resvgWasm,
  fonts: [
    { weight: 400, data: inter400 },
    { weight: 600, data: inter600 },
    { weight: 700, data: inter700 },
    { weight: 800, data: inter800 },
  ],
};
