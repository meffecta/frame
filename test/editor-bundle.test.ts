import { build } from "esbuild";
import { expect, it } from "vitest";

/** Checking what comes in is the Worker's job. The library for it is five times as large as the editor itself. */
it("the editor's page does not carry zod", async () => {
  const { metafile } = await build({
    entryPoints: ["editor/main.tsx"],
    bundle: true,
    write: false,
    metafile: true,
    outdir: "out",
    tsconfig: "tsconfig.editor.json",
    loader: { ".woff2": "file" },
    logLevel: "silent",
  });
  const importers = Object.entries(metafile.inputs)
    .filter(([file, { imports }]) => !file.includes("node_modules") && imports.some((i) => i.path.includes("node_modules/zod/")))
    .map(([file]) => file);
  expect(importers).toEqual([]);
});
