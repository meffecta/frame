/**
 * Write the website's page in every language, from scripts/site-page.ts and languages/.
 *
 *   pnpm site            the pages
 *   pnpm site:images     the pictures on them too, when a widget or a bundled layout has changed
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { CODES } from "../languages/index";
import { folderOf, sitePage } from "./site-page";

for (const code of CODES) {
  const folder = `site/${folderOf(code)}`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}index.html`, await sitePage(code));
  console.log(`${folder}index.html`);
}
