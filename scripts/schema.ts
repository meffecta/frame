/**
 * Write what is generated from the zod definitions in src/layout/schema.ts:
 * layout.schema.json and the widget reference in docs/layout.md. Run
 * `pnpm schema` after changing a widget's options; tests fail if either is
 * out of date.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { layoutJsonSchema } from "../src/layout/schema";
import { withWidgetReference } from "./layout-docs";

writeFileSync("layout.schema.json", `${JSON.stringify(layoutJsonSchema(), null, 2)}\n`);
writeFileSync("docs/layout.md", withWidgetReference(readFileSync("docs/layout.md", "utf8")));
console.log("wrote layout.schema.json and the widget reference in docs/layout.md");
