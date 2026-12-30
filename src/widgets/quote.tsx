import { align, defineWidget, FACTS_H, T } from "../kit";
import { type QuoteLanguage, quote as quotes } from "../sources/quote";

/** From across the room down to the size of everything else. */
const SIZES = [60, 50, 42, 36, 32, T.body];
const LEADING = 1.25;

const MARKS: Record<QuoteLanguage, [string, string]> = { sv: ["”", "”"], en: ["“", "”"], de: ["„", "“"] };

/** How many lines a text takes, at a guess: text cannot be measured before layout. */
function lines(text: string, size: number, width: number): number {
  const room = Math.max(1, Math.floor(width / (size * 0.55)));
  let count = 1;
  let used = 0;
  for (const word of text.split(" ")) {
    if (used > 0 && used + 1 + word.length > room) {
      count++;
      used = 0;
    }
    used += (used > 0 ? 1 : 0) + word.length;
  }
  return count;
}

/** One quote, the same all day, as large as the box allows. */
export const quote = defineWidget({
  type: "quote",
  name: "Quote of the day",
  group: "Other",
  description:
    "A quote and who said it, a new one every day, as large as the box allows. Follows the language of the board: German, Swedish (mostly proverbs), or else English.",
  options: {
    align: align(["left", "center", "right"], "left"),
  },
  needs: () => ({ quote: quotes() }),
  row: { height: 200 },
  render({ options, data: { quote }, rect }) {
    const across = options.align === "center" ? "center" : options.align === "right" ? "flex-end" : "flex-start";
    const [open, close] = MARKS[quote.language];
    const room = rect.h - FACTS_H;
    const fits = (text: string, size: number) => lines(text, size, rect.w) * size * LEADING <= room;
    const said = `${open}${quote.text}${close}`;
    const size = SIZES.find((s) => fits(said, s)) ?? T.body;
    // In a box too small for all of it, as many words as there is room for.
    const words = quote.text.split(" ");
    while (words.length > 1 && !fits(`${open}${words.join(" ")}…${close}`, size)) words.pop();
    const text = fits(said, size) ? said : `${open}${words.join(" ")}…${close}`;
    return (
      <div
        style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, alignItems: across, justifyContent: "center" }}
      >
        <div style={{ fontSize: size, fontWeight: 500, lineHeight: LEADING, textAlign: options.align, maxWidth: rect.w }}>{text}</div>
        <div style={{ display: "flex", alignItems: "flex-end", height: FACTS_H, fontSize: T.small, lineHeight: 1.3, whiteSpace: "nowrap" }}>
          {quote.author}
        </div>
      </div>
    );
  },
});
