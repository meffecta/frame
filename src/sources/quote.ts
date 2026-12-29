import { defineSource, type SourceContext } from "../kit/source";
import { languageOf } from "../kit/words";
import { PROVERBS, QUOTES } from "./quotes-sv";

/**
 * One quote a day, in the board's language. German and English come from Zitat-Service
 * (https://www.zitat-service.de, free, no key), Swedish from a list of our own.
 */

const QUOTE_LANGUAGES = ["sv", "en", "de"] as const;
export type QuoteLanguage = (typeof QUOTE_LANGUAGES)[number];

export interface Quote {
  text: string;
  author: string;
  language: QuoteLanguage;
}

const API = "https://api.zitat-service.de/v1/quote";
/** Longer ones get too small to read from across the room. */
const LONGEST = 160;
/** Every call gives a random quote, so a few are tried until one will do. */
const TRIES = 6;
/** What the typefaces have: Latin as in western Europe, and typographic punctuation. */
const PRINTABLE = /^[\u0020-\u00ff\u2010-\u203a\u20ac]+$/;

/** The board hangs where children read it, and anyone can add a quote to the service. */
const UNFIT =
  /fuck|shit|bitch|bastard|\b(ass|arse|asshole|arsehole|cunt|dick|whore|slut|damn|goddamn)\b|schei(ß|ss)|arsch|\b(ge)?fick|\b(hure|nutte|fotze|kacke|pisse?n?|verdammt\w*)\b|\bsex|hitler|goebbels|himmler/i;

export const quote = defineSource({
  id: "quote",
  name: { en: "Quote of the day", sv: "Dagens citat", nb: "Dagens sitat", de: "Zitat des Tages" },
  quiet: true,
  async load(ctx): Promise<Quote> {
    const own = languageOf(ctx.config.locale);
    const language = QUOTE_LANGUAGES.find((l) => l === own) ?? "en";
    if (language === "sv") return swedish(ctx.today);
    return ctx.remember(`${language}:${ctx.today}`, 2 * 86_400, () => fromService(ctx, language));
  },
});

/** Goes through the whole list before any comes back, and far enough at a time that neighbours don't follow each other. */
export function swedish(today: string): Quote {
  const all = [...PROVERBS.map((text) => ({ text, author: "Svenskt ordspråk" })), ...QUOTES];
  const day = Math.floor(Date.parse(`${today}T00:00:00Z`) / 86_400_000);
  return { ...all[(day * 61) % all.length], language: "sv" };
}

async function fromService({ fetch }: Pick<SourceContext, "fetch">, language: QuoteLanguage): Promise<Quote> {
  for (let i = 0; i < TRIES; i++) {
    const res = await fetch(`${API}?language=${language}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`zitat-service HTTP ${res.status}`);
    const body = (await res.json()) as { quote?: string; authorId?: number; authorName?: string };
    const text = tidy(body.quote);
    const author = tidy(body.authorName);
    // Author 0 is "unknown": mostly sayings, many of them in dialect.
    if (
      text &&
      author &&
      body.authorId !== 0 &&
      text.length <= LONGEST &&
      PRINTABLE.test(text + author) &&
      !UNFIT.test(`${text} ${author}`)
    ) {
      return { text, author, language };
    }
  }
  throw new Error(`zitat-service had no short quote in ${TRIES} tries`);
}

/** One line, without the quotation marks some come with. */
function tidy(text = ""): string {
  const line = text.replace(/\s+/g, " ").trim();
  return /^["“”„»«][^"“”„»«]*["“”„»«]$/.test(line) ? line.slice(1, -1).trim() : line;
}
