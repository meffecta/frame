import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { CODES, type LanguageCode } from "../languages/index";
import { editor } from "../languages/sv/editor";
import { site } from "../languages/sv/site";
import { folderOf, sitePage } from "../scripts/site-page";

const pageOf = (code: LanguageCode) => readFileSync(`site/${folderOf(code)}index.html`, "utf8");
/** What a page takes from site/: its pictures, styles, scripts and links. */
const filesOf = (code: LanguageCode) =>
  [...pageOf(code).matchAll(/(?:src|href)="([^"#:]+)"|url\(([^)]+)\)/g)].map(([, a, b]) => {
    const path = posix.join("site", folderOf(code), a ?? b);
    return path.endsWith("/") || path === "site" ? posix.join(path, "index.html") : path;
  });

describe("the website", () => {
  it.each(CODES)("is as `pnpm site` writes it: %s", async (code) => {
    expect(pageOf(code) === (await sitePage(code)), "run `pnpm site`").toBe(true);
  });

  it.each(CODES)("has every file its page names: %s", (code) => {
    const files = filesOf(code);
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((f) => !existsSync(f))).toEqual([]);
  });

  it("has no board or photo that no page shows", () => {
    // The page's own script changes the pictures at the top and beside the layout file.
    const swapped = /today-(06|12|17)|family|kitchen|minimal/;
    const named = new Set(CODES.flatMap(filesOf));
    const kept = [...CODES.map((c) => `site/${folderOf(c)}boards`), "site/photos"].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`));
    expect(kept.filter((f) => !named.has(f) && !swapped.test(f))).toEqual([]);
  });

  it("leads from every page to all the others", () => {
    for (const code of CODES) {
      for (const other of CODES) expect(pageOf(code)).toContain(`hreflang="${other}" href="https://frame.meffecta.com/${folderOf(other)}"`);
    }
  });

  it("uses all its texts, and the editor's where there is one", () => {
    const code = ["scripts/site-page.ts", "scripts/site-images.ts"].map((f) => readFileSync(f, "utf8")).join("\n");
    const others = readFileSync("fixtures/index.ts", "utf8");
    expect(Object.keys(site).filter((text) => !`${code}${others}`.includes(JSON.stringify(text)))).toEqual([]);
    expect(Object.keys(site).filter((text) => Object.hasOwn(editor, text))).toEqual([]);
  });

  it("keeps nothing about the camera or the place in its photos", () => {
    for (const f of readdirSync("fixtures/photos").filter((f) => f.endsWith(".jpg"))) {
      expect(readFileSync(`fixtures/photos/${f}`, "latin1"), f).not.toMatch(/Exif|xmpmeta|Photoshop/);
    }
  });
});
