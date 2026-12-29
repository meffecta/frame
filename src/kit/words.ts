/** Something said in several languages. English is what the others fall back to. */
export type Local = { en: string; [language: string]: string };

/** The same words in another language, as many of them as there are. */
type Translated<W> = { [K in keyof W]?: W[K] extends (...a: infer A) => string ? (...a: A) => string : string };

/** A component's own words: English in full, other languages as far as they go. */
export type WordTable<W> = { en: W } & { [language: string]: Translated<NoInfer<W>> };

/** "nb-NO" → "nb". Norwegian has several codes; all of them read bokmål here. */
export function languageOf(locale: string): string {
  const language = locale.toLowerCase().split("-")[0];
  return language === "no" || language === "nn" ? "nb" : language;
}

export function say(text: Local, locale: string): string {
  return text[languageOf(locale)] ?? text.en;
}

export function wordsFor<W>(table: WordTable<W> | undefined, locale: string): W {
  return { ...table?.en, ...table?.[languageOf(locale)] } as W;
}
