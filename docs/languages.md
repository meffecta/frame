# Languages

The editor and the website are in English, German and Swedish. The board speaks those and Norwegian. English is in the code, next to where it is used, and the other languages are in `languages/`.

| file | what it has | who uses it |
|---|---|---|
| `languages/<code>/shared.ts` | words the board and the editor both use, such as the widgets' names | both |
| `languages/<code>/editor.ts` | the rest of the editor | the editor and the website |
| `languages/<code>/site.ts` | the rest of the website, and the example family on it | the website |
| `src/render/i18n.ts` | what the board itself says in more than one place, such as the weather | the board |
| `words` in a widget's file | what only that widget says | the board |

Each text is translated once. What `shared.ts` has is not repeated in `editor.ts`, nor what that has in `site.ts`; tests say so if it is.

## How a text is written

```ts
t("Wakes at");
t("{n} frames", { n });
t("Read <a>the guide</a>.");
t("Place#position");
```

- The English text is the key. Change it in the code, and change the key in every language.
- `{name}` is filled in. A translation can put it anywhere, but has to have it.
- `<a>…</a>` goes around the words that become a link.
- Where English has one word for two things, say which after a `#`. It is not shown.
- Where a number changes the words, a translation has one text for each form: `"{n} frames": { one: "{n} ram", other: "{n} ramar" }`. The forms are the ones [Intl.PluralRules](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/PluralRules) has for the language.

The backend does not know who is reading. It sends the text and its values (`src/told.ts`), and the editor puts them into words. Agents get English.

## Adding a language

French, for example:

1. Copy `languages/sv/` to `languages/fr/` and translate the right-hand side of the three files. Keep `Record<Text, Entry>` as in `languages/de/`, and the typecheck tells you what is missing.
2. Add it to `languages/index.ts`:

   ```ts
   fr: { name: "Français", locale: "fr-FR", editor: async () => (await import("./fr/editor")).editor },
   ```

   The editor now offers it, and chooses it by itself for a browser set to French.
3. Teach the board: add `fr` to `src/render/i18n.ts`, and to `words` in the widgets that have them. What is missing there is said in English. Then add its locale to `LOCALES` in `editor/contentpage.tsx`.
4. Take two pictures and put them in `site/fr/`: `editor.png`, the editor in French with example data, and `og.png`, the top of the page at 1200 × 630.
5. Run `pnpm site:images`. It draws the boards in French and writes the page, and the other pages link to it.
6. Run `pnpm check`.

The makers of the display have their own pages in some languages. If yours is one of them, add the addresses to `SHOP` in `scripts/site-page.ts`.

## Letters

The fonts on the board, in the editor and on the website have the Latin letters of Western Europe and the Nordic countries. A language that needs others, such as Polish, Greek or Ukrainian, needs their font files too: `src/worker/assets.ts` and `scripts/node-assets.ts` for the board, `editor/` for the editor and `site/fonts/` for the website.
