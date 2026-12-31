import { languageOf } from "../src/kit/words";
import type { Entries } from "./text";

/**
 * The languages of the editor and the website. To add one, see
 * docs/languages.md. The words are loaded when they are needed, so a language
 * costs nothing for those who read another.
 */
export interface Language {
  /** What those who speak it call it. */
  name: string;
  /** How it writes dates and numbers. */
  locale: string;
  editor(): Promise<Entries>;
}

export const LANGUAGES = {
  en: { name: "English", locale: "en-GB", editor: async () => ({}) },
  de: { name: "Deutsch", locale: "de-DE", editor: async () => (await import("./de/editor")).editor },
  sv: { name: "Svenska", locale: "sv-SE", editor: async () => (await import("./sv/editor")).editor },
} satisfies Record<string, Language>;

export type LanguageCode = keyof typeof LANGUAGES;
export const CODES = Object.keys(LANGUAGES) as LanguageCode[];

/** The first of these, in the order someone prefers them, that there is. */
export function bestOf(wanted: readonly string[]): LanguageCode {
  return wanted.map(languageOf).find((l): l is LanguageCode => Object.hasOwn(LANGUAGES, l)) ?? "en";
}
