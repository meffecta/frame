import type { ComponentChildren } from "preact";
import { bestOf, CODES, LANGUAGES, type LanguageCode } from "../languages/index";
import type { Text } from "../languages/sv/editor";
import { english, type Message, type Say, speaker, type With } from "../languages/text";
import type { EditorState } from "../src/editor/http";

/**
 * The language of the editor: the browser's, until another is chosen under
 * Place and language. It belongs to the browser and not to the frames, which
 * have a language of their own.
 */
let code: LanguageCode = "en";
let say: Say = english;

export const language = (): LanguageCode => code;
/** For dates and numbers. */
export const locale = (): string => LANGUAGES[code].locale;

/** Loads the words and uses them from now on. What is on the screen has to be drawn again. */
export async function speak(next: LanguageCode): Promise<void> {
  const entries = await LANGUAGES[next].editor();
  say = speaker(LANGUAGES[next].locale, entries);
  code = next;
  document.documentElement.lang = code;
  document.title = t("Frame editor");
}

const KEPT = "language";
/** Browsers can be set to refuse a page its storage. Then the choice lasts until the page is closed. */
export function remember(chosen: LanguageCode): void {
  try {
    localStorage.setItem(KEPT, chosen);
  } catch {}
}
export function preferred(): LanguageCode {
  let kept: string | null = null;
  try {
    kept = localStorage.getItem(KEPT);
  } catch {}
  return CODES.find((c) => c === kept) ?? bestOf(navigator.languages);
}

/** The editor's own texts. The types know which there are, and what goes in them. */
export const t = <S extends Text>(text: S, ...[values]: With<S, string | number>): string => say(values ? { text, values } : text);
/** What comes from the backend, in the words there are for it. */
export const tell = (message: string | Message): string => say(message);

/** A text with links or bold words in it: `<a>…</a>` becomes what `tags.a` makes of the words. */
export function rich(text: string, tags: Record<string, (words: string) => ComponentChildren>): ComponentChildren {
  return text.split(/(<\w+>.*?<\/\w+>)/).map((part) => {
    const [, tag, words] = /^<(\w+)>(.*)<\/\w+>$/.exec(part) ?? [];
    return tag && Object.hasOwn(tags, tag) ? tags[tag](words) : part;
  });
}

/** "Kitchen, Hallway and Office" */
export const listed = (names: string[]): string => new Intl.ListFormat(locale()).format(names);
export const dated = (date: Date | number, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(locale(), options).format(date);
export const numbered = (n: number, options?: Intl.NumberFormatOptions): string => new Intl.NumberFormat(locale(), options).format(n);

/**
 * What the backend says about widgets, data sources and the layouts that come
 * with it, in the language of the editor. A layout that has been saved keeps the name it was saved with.
 */
export function inWords(state: EditorState, say: Say = tell): EditorState {
  const named = <L extends { name?: string }>(l: L): L => (l.name ? { ...l, name: say(l.name) } : l);
  return {
    ...state,
    layouts: state.layouts.map((l) => (l.original ? { ...l, layout: named(l.layout) } : l)),
    presets: state.presets.map(named),
    shelf: state.shelf.map((w) => ({
      ...w,
      name: say(w.name),
      group: say(w.group),
      ...(w.missing ? { missing: say(w.missing) } : {}),
      fresh: typeof w.fresh.text === "string" ? { ...w.fresh, text: say(w.fresh.text) } : w.fresh,
    })),
    sources: state.sources.map((s) => ({ ...s, schema: described(s.schema, say) })),
    schema: described(state.schema, say),
  };
}

/** A JSON Schema with its titles and descriptions put into words. */
function described<T>(schema: T, say: Say): T {
  if (Array.isArray(schema)) return schema.map((s) => described(s, say)) as T;
  if (typeof schema !== "object" || schema === null) return schema;
  return Object.fromEntries(
    Object.entries(schema).map(([key, v]) => [
      key,
      (key === "title" || key === "description") && typeof v === "string" ? say(v) : described(v, say),
    ]),
  ) as T;
}
