import { build } from "esbuild";
import { expect, it } from "vitest";

const bundled = build({
  entryPoints: { editor: "editor/main.tsx" },
  bundle: true,
  splitting: true,
  format: "esm",
  write: false,
  metafile: true,
  outdir: "out",
  tsconfig: "tsconfig.editor.json",
  loader: { ".woff2": "file" },
  logLevel: "silent",
});

/** Checking what comes in is the Worker's job. The library for it is five times as large as the editor itself. */
it("the editor's page does not carry zod", async () => {
  const { metafile } = await bundled;
  const importers = Object.entries(metafile.inputs)
    .filter(([file, { imports }]) => !file.includes("node_modules") && imports.some((i) => i.path.includes("node_modules/zod/")))
    .map(([file]) => file);
  expect(importers).toEqual([]);
});

it("the editor's page loads only the language it is shown in", async () => {
  const { metafile } = await bundled;
  const words = (inputs: object) => Object.keys(inputs).filter((f) => /^languages\/\w+\//.test(f));
  expect(words(metafile.outputs["out/editor.js"].inputs)).toEqual([]);
  const files = Object.values(metafile.outputs).map((o) => new Set(words(o.inputs).map((f) => f.split("/")[1])));
  for (const languages of files) expect(languages.size).toBeLessThanOrEqual(1);
});
