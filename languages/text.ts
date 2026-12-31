/**
 * How the editor and the website say things in other languages.
 *
 * English is in the code, where it is used, and is the key to the others:
 * `t("Wakes at")`. A text can have places to fill in, `{name}`, and tags
 * around words that become a link, `<a>like this</a>`. Where English has one
 * word for two things, what is meant follows a #: `t("Place#position")`.
 *
 * What the board itself says is not here: src/render/i18n.ts and each widget's `words`.
 */

/** A text, or one for each form a number asks for, chosen by the value called `n`. */
export type Entry = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>);
export type Entries = Readonly<Record<string, Entry>>;

/** A text and what goes in it, for whoever shows it to put into words. */
export interface Message {
  text: string;
  values?: Readonly<Record<string, Value>>;
}
export type Value = string | number | Message | readonly Message[];

type Names<S extends string> = S extends `${string}{${infer N}}${infer Rest}` ? N | Names<Rest> : never;
/** The values a text needs, if any: `[]` or `[{ name: … }]`. */
export type With<S extends string, V> = [Names<S>] extends [never] ? [] : [values: Record<Names<S>, V>];

/** English needs an entry only where a number changes the words. */
const ENGLISH: Entries = {
  "{n} people": { one: "{n} person", other: "{n} people" },
  "{n} calendars": { one: "{n} calendar", other: "{n} calendars" },
  "{n} lists": { one: "{n} list", other: "{n} lists" },
  "{n} frames": { one: "{n} frame", other: "{n} frames" },
  "days#unit": { one: "day", other: "days" },
  "weeks#unit": { one: "week", other: "weeks" },
  "months#unit": { one: "month", other: "months" },
};

export type Say = (message: string | Message) => string;

/** Says things in one language, and in English what that has no words for. */
export function speaker(locale: string, entries: Entries): Say {
  const rules = new Intl.PluralRules(locale);
  const entryFor = (text: string): Entry => {
    for (const from of [entries, ENGLISH]) if (Object.hasOwn(from, text)) return from[text];
    return text.replace(/#[a-z]+$/, "");
  };
  const say: Say = (message) => {
    const { text, values = {} } = typeof message === "string" ? { text: message } : message;
    const entry = entryFor(text);
    const words = typeof entry === "string" ? entry : (entry[rules.select(Number(values.n))] ?? entry.other);
    return words.replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(values, name) ? show(values[name]) : all));
  };
  const show = (v: Value): string => (Array.isArray(v) ? v.map(say).join(", ") : typeof v === "object" ? say(v as Message) : String(v));
  return say;
}

export const english: Say = speaker("en-GB", {});
