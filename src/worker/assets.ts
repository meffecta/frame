import bitter300 from "@fontsource/bitter/files/bitter-latin-300-normal.woff";
import bitter400 from "@fontsource/bitter/files/bitter-latin-400-normal.woff";
import bitter500 from "@fontsource/bitter/files/bitter-latin-500-normal.woff";
import bitter600 from "@fontsource/bitter/files/bitter-latin-600-normal.woff";
import bitter700 from "@fontsource/bitter/files/bitter-latin-700-normal.woff";
import inter300 from "@fontsource/inter/files/inter-latin-300-normal.woff";
import inter400 from "@fontsource/inter/files/inter-latin-400-normal.woff";
import inter500 from "@fontsource/inter/files/inter-latin-500-normal.woff";
import inter600 from "@fontsource/inter/files/inter-latin-600-normal.woff";
import inter700 from "@fontsource/inter/files/inter-latin-700-normal.woff";
import jost300 from "@fontsource/jost/files/jost-latin-300-normal.woff";
import jost400 from "@fontsource/jost/files/jost-latin-400-normal.woff";
import jost500 from "@fontsource/jost/files/jost-latin-500-normal.woff";
import jost600 from "@fontsource/jost/files/jost-latin-600-normal.woff";
import jost700 from "@fontsource/jost/files/jost-latin-700-normal.woff";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import yogaWasm from "satori/yoga.wasm";
import type { RenderAssets } from "../render/renderer";

/**
 * Workers cannot compile wasm from bytes at runtime, so the modules are static
 * imports. Keep the font list in step with scripts/node-assets.ts.
 */
export const workerAssets: RenderAssets = {
  yogaWasm,
  resvgWasm,
  fonts: [
    { name: "Jost", weight: 300, data: jost300 },
    { name: "Jost", weight: 400, data: jost400 },
    { name: "Jost", weight: 500, data: jost500 },
    { name: "Jost", weight: 600, data: jost600 },
    { name: "Jost", weight: 700, data: jost700 },
    { name: "Inter", weight: 300, data: inter300 },
    { name: "Inter", weight: 400, data: inter400 },
    { name: "Inter", weight: 500, data: inter500 },
    { name: "Inter", weight: 600, data: inter600 },
    { name: "Inter", weight: 700, data: inter700 },
    { name: "Bitter", weight: 300, data: bitter300 },
    { name: "Bitter", weight: 400, data: bitter400 },
    { name: "Bitter", weight: 500, data: bitter500 },
    { name: "Bitter", weight: 600, data: bitter600 },
    { name: "Bitter", weight: 700, data: bitter700 },
  ],
};
