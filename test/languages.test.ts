import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { widgetSchemas } from "../editor/widgets";
import { inWords, rich } from "../editor/words";
import { bestOf, CODES, LANGUAGES } from "../languages/index";
import { shared as nb } from "../languages/nb/shared";
import { shared as sharedSv } from "../languages/sv/shared";
import { type Entries, type Entry, english, speaker } from "../languages/text";
import { configFor } from "../src/config";
import type { EditorState } from "../src/editor/http";
import { titleOf } from "../src/kit/source";
import { DEFAULT_LAYOUTS } from "../src/layout/library";
import { type AnyWidget, layoutJsonSchema, parseLayout } from "../src/layout/schema";
import { whatIsMissing } from "../src/render/draw";
import { emptyState } from "../src/state/state";
import { allSources, fresh, widgets } from "../src/widgets/index";

const OTHERS = CODES.filter((c) => c !== "en");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const NOWHERE = configFor(emptyState().settings);

/** What the editor shows of the widgets, the sources and the bundled layouts: all that is not written in its own files. */
function fromTheBackend(): { state: EditorState; texts: Set<string> } {
  const texts = new Set<string>();
  const settings = allSources().flatMap((s) => Object.entries((s.settings ?? {}) as Record<string, z.ZodType>).map((e) => titleOf(...e)));
  const reasons = settings.map((title) => `set ${title.charAt(0).toLowerCase()}${title.slice(1)}`);
  const state = {
    layouts: Object.values(DEFAULT_LAYOUTS)
      .flatMap((l) => Object.values(l))
      .map((layout) => ({ id: "x", layout, standard: true, original: true })),
    presets: readdirSync("layouts")
      .filter((f) => f.endsWith(".json"))
      .map((f) => parseLayout(JSON.parse(readFileSync(`layouts/${f}`, "utf8"))).layout),
    shelf: widgets.map((w) => {
      const options = fresh(w) as AnyWidget;
      return { ...w, fresh: options, missing: whatIsMissing(options, NOWHERE, () => undefined) };
    }),
    sources: allSources().flatMap((s) => (s.settings ? [{ id: s.id, title: s.name, schema: z.toJSONSchema(z.object(s.settings)) }] : [])),
    schema: layoutJsonSchema(),
  } as unknown as EditorState;
  const note = (text: string) => {
    texts.add(text);
    return text;
  };
  inWords({ ...state, schema: {} }, (m) => note(typeof m === "string" ? m : m.text));
  for (const r of reasons) note(r);
  // The rest of the schema is for those who write layouts by hand.
  for (const { description, properties } of Object.values(widgetSchemas(state.schema))) {
    if (description) note(description);
    for (const [key, prop] of Object.entries(properties)) {
      if (["type", "span", "ink", "box"].includes(key)) continue;
      note(prop.title ?? capital(key));
      if (prop.description) note(prop.description);
      for (const value of prop.enum ?? []) if (typeof value === "string") note(capital(value));
    }
  }
  return { state, texts };
}

const forms = (e: Entry) => (typeof e === "string" ? [e] : Object.values(e));
/** What has to be the same in every language: the places to fill in and the tags. */
const parts = (text: string) => (text.match(/\{\w+\}|<\/?\w+>/g) ?? []).sort();
const code = ["editor", "src"]
  .flatMap((dir) => readdirSync(dir, { recursive: true, encoding: "utf8" }).map((f) => `${dir}/${f}`))
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");
/** Written in the code, or the value of an option there, which is shown with a capital. */
const used = (text: string) =>
  [text, text.charAt(0).toLowerCase() + text.slice(1)].some((t) => ['"', "'", "`"].some((q) => code.includes(q + t + q)));

describe.each(OTHERS)("the editor in %s", (language) => {
  it("has words for everything the widgets and the sources show", async () => {
    const words = await LANGUAGES[language].editor();
    const lacking = [...fromTheBackend().texts].filter((t) => /[a-z]/i.test(t) && !Object.hasOwn(words, t));
    expect(lacking, `Add these to languages/${language}/editor.ts, or shared.ts if the board says them too`).toEqual([]);
  });

  it("fills in the same places, and has a form for every number", async () => {
    const { locale, editor } = LANGUAGES[language];
    const needed = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    for (const [text, entry] of Object.entries<Entry>(await editor())) {
      for (const form of forms(entry)) {
        expect(form.trim(), text).toBe(form);
        expect(form, text).not.toBe("");
        expect(parts(form), text).toEqual(parts(text));
      }
      if (typeof entry !== "string") expect(Object.keys(entry).sort(), text).toEqual([...needed].sort());
    }
  });

  it("leaves a new widget as sound as it was", async () => {
    const say = speaker(LANGUAGES[language].locale, await LANGUAGES[language].editor());
    const { state } = fromTheBackend();
    const translated = inWords(state, say);
    expect(translated.shelf.map((w) => w.type)).toEqual(state.shelf.map((w) => w.type));
    for (const { fresh, type } of translated.shelf) {
      const rows = [{ height: "fill", widgets: [fresh] }];
      expect(parseLayout({ ...DEFAULT_LAYOUTS.L.portrait, rows }).problems, type).toEqual([]);
    }
  });
});

describe("the texts", () => {
  it("are all used", async () => {
    const { texts } = fromTheBackend();
    const unused = Object.keys(await LANGUAGES.sv.editor()).filter((t) => !texts.has(t) && !used(t));
    expect(unused).toEqual([]);
  });

  it("are the same ones in every language, also on the board", async () => {
    const keys = async (l: keyof typeof LANGUAGES) => Object.keys(await LANGUAGES[l].editor()).sort();
    for (const l of OTHERS) expect(await keys(l), l).toEqual(await keys("sv"));
    expect(Object.keys(nb).sort()).toEqual(Object.keys(sharedSv).sort());
  });

  it("are translated in one place when the board says them too", () => {
    for (const w of widgets) expect(Object.keys(sharedSv), w.type).toContain(w.name);
    for (const l of OTHERS) {
      const own = readFileSync(`languages/${l}/editor.ts`, "utf8");
      for (const text of Object.keys(sharedSv))
        expect(
          own.split("\n").some((line) => line.trim().startsWith(`${JSON.stringify(text)}:`)),
          text,
        ).toBe(false);
    }
  });
});

describe("saying something", () => {
  const entries: Entries = {
    "{n} frames": { one: "{n} ram", other: "{n} ramar" },
    "On#days": "På",
    "Not saved. {why}": "Inte sparat. {why}",
    no: "nej",
  };
  const say = speaker("sv-SE", entries);

  it("chooses the form for the number, and fills in what is said too", () => {
    expect([1, 2].map((n) => say({ text: "{n} frames", values: { n } }))).toEqual(["1 ram", "2 ramar"]);
    expect(say({ text: "Not saved. {why}", values: { why: { text: "no" } } })).toBe("Inte sparat. nej");
  });

  it("falls back on English, without the note about what is meant", () => {
    expect(say("Off#days")).toBe("Off");
    expect(english("On#days")).toBe("On");
    expect([1, 2].map((n) => english({ text: "{n} people", values: { n } }))).toEqual(["1 person", "2 people"]);
  });

  it("does not take a name for a text", () => {
    expect(say({ text: "Not saved. {why}", values: { why: "no {n} On#days" } })).toBe("Inte sparat. no {n} On#days");
    expect(say("constructor")).toBe("constructor");
  });

  it("puts links where the words are", () => {
    expect(rich("Made under <a>Layouts</a>.", { a: (w) => `[${w}]` })).toEqual(["Made under ", "[Layouts]", "."]);
  });

  it("goes by what the browser prefers", () => {
    expect(bestOf(["fr-CH", "de-CH", "en"])).toBe("de");
    expect(bestOf(["sv"])).toBe("sv");
    expect(bestOf(["fr", "constructor"])).toBe("en");
  });
});
