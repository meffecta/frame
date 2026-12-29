/**
 * Build the layout editor (editor/) into dist/site/editor/, which the Worker
 * serves at /editor. Wrangler runs this by itself before `pnpm dev` and
 * `pnpm deploy` (see "build" in wrangler.jsonc).
 */
import { cpSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

const out = "dist/site/editor";
mkdirSync(out, { recursive: true });
await build({
  entryPoints: { editor: "editor/main.tsx" },
  outdir: out,
  bundle: true,
  minify: true,
  target: "es2022",
  tsconfig: "tsconfig.editor.json",
  loader: { ".woff2": "file" },
  assetNames: "[name]",
  logLevel: "warning",
});
cpSync("editor/index.html", `${out}/index.html`);
