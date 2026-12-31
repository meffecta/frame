# Adding a widget or a data source

A **widget** draws something in a box. A **source** fetches something for widgets to draw. Each is one file, and a widget is added to one list. Everything else follows from those files: the layout format, the [reference](layout.md#widgets), the editor's shelf and forms, what is fetched, and most of the tests.

```
a layout ──► which widgets are on the board?
               │
               ├─ each says what it needs        needs: (o) => ({ next: departures({ stop: o.stop }) })
               ├─ each request is loaded once    sources: settings, timeout, last good answer
               └─ each is drawn in its box       render({ options, data, rect, ctx, t })
```

A source never knows which widgets use it, and a widget never fetches. A source that no widget on the board asks for is not loaded.

The example on this page is a departure board. All of it is in [`examples/departures.tsx`](../examples/departures.tsx), and [`test/extension.test.ts`](../test/extension.test.ts) runs it.

## A widget without a source

Create `src/widgets/greeting.tsx`:

```tsx
import { Color, colour, defineWidget, T, z } from "../kit";

export const greeting = defineWidget({
  type: "greeting",
  name: "Greeting",
  group: "Other",
  description: "Says hello to someone.",
  options: {
    to: z.string().max(40).describe("Who to greet."),
    color: colour.default("black").describe("Colour of the text.").meta({ title: "Colour" }),
  },
  sample: { to: "Alva" },
  row: { height: 80 },
  words: {
    en: { hello: (name: string) => `Hello, ${name}!` },
    sv: { hello: (name) => `Hej ${name}!` },
  },
  render: ({ options, t }) => <div style={{ fontSize: T.body, color: Color[options.color] }}>{t.hello(options.to)}</div>,
});
```

Add it to the list in [`src/widgets/index.ts`](../src/widgets/index.ts), and run:

```sh
pnpm schema                             # layout.schema.json and the reference in docs/layout.md
pnpm render --layout my-layout.json     # look at out/preview.png
pnpm check                              # your widget is tested by being in the list
```

It is now on the editor's shelf, with a form for its options.

| field | |
|---|---|
| `type` | What a layout file calls it. Lower case. Changing it later breaks people's layouts. |
| `name`, `group` | What the editor calls it, and under which heading. |
| `description` | One or two sentences. Shown in the editor and the reference, and read by agents that write layouts. |
| `options` | Its settings, as [zod](https://zod.dev) types. Give each a `.describe()`, and a `.default()` if it can have one. `.meta({ title })` is its label in the editor. `heading`, `align`, `colour` and `who` in the kit are ready-made. See [What belongs in an option](#what-belongs-in-an-option). |
| `sample` | Options a new one gets in the editor. Every option without a default needs one here. |
| `needs`, `uses` | Sources it cannot do without, and sources it can. See below. |
| `requires` | For a setting it reads itself: `(config) => config.location ? undefined : "set the place"`. |
| `agents` | `true` when agents fill it in through the API. |
| `surface` | `"paper"` (the default) for black on white. `"filled"` when it paints its whole box itself, like `hours`. `"sheet"` for what a camera is to read, like `qr`: black on solid white also on a photo, without `ink` and `box`. |
| `row` | The row it gets when it is added in the editor: `height` in pixels, and `bleed` to run edge to edge. |
| `words` | Its own words. English is required, and stands in for whatever another language lacks. The widget's name, description and options are shown in the editor, so they go in `languages/` too: [languages.md](languages.md). The tests name what is missing. |
| `render` | Draws it. See [Drawing](#drawing). |

`span`, and for widgets on paper `ink` and `box`, are added to every widget. White text and standing on a photo are taken care of.

### What belongs in an option

An option is a choice about this one widget: how it looks, or which of several things it shows. What it shows is **content**, which all frames share and which is set in one place in the editor. So a widget has no list of birthdays in it; it reads `ctx.config.people` and has an option for whose.

An option that picks from the content is marked with `FROM`, and the editor then offers what there is:

| `.meta({ [FROM]: … })` | the option is | the value |
|---|---|---|
| `"people"` | a list of texts. `who("the birthdays")` in the kit makes one | names. Empty: everyone |
| `"lists"` | a text | the list's id |
| `"countdowns"` | a text | the occasion's id |
| `"networks"` | a text | the WiFi network's id |

## A source

Create `src/sources/departures.ts`:

```tsx
export const departures = defineSource({
  id: "departures",
  name: { en: "Departures", sv: "Avgångar" },
  secrets: {
    DEPARTURES_KEY: z.string().describe("Key from transit.example."),
  },
  async load({ fetch, secrets }, { stop }: { stop: string }): Promise<Departure[]> {
    const res = await fetch(`https://transit.example/stops/${encodeURIComponent(stop)}`, {
      headers: { Authorization: `Bearer ${secrets.DEPARTURES_KEY}` },
    });
    if (!res.ok) throw new Error(`transit.example HTTP ${res.status}`);
    const body = (await res.json()) as { departures: Departure[] };
    return body.departures;
  },
});
```

A source can have two kinds of values that the owner has to give:

- **`secrets`**: a key or a password, in capitals. A secret of the Worker, uploaded with the passwords.
- **`settings`**: anything else, such as an area or a contact address. Set in the editor under **Content → Place and language**, in a form made from the zod types. Give each a `.describe()` and a `.meta({ title })`.

There is no list of sources. A source is found through the widgets that ask for it:

```tsx
  needs: (options) => ({ next: departures({ stop: options.stop }) }),
```

In `render`, `data.next` is then a `Departure[]`, typed. Two widgets that ask for the same stop share one answer, and another stop is another request. A source that takes no parameters is asked for with `weather()`.

- **`needs`**: always there when `render` is called. When the source has nothing to give, the box says why and `render` is not called.
- **`uses`**: may be `undefined`, and the widget draws without it.

What `load` gets:

| | |
|---|---|
| `settings`, `secrets` | The values of the source's own, checked. Without a valid value `load` is not called, and the board and the editor say what to set. |
| `fetch` | Use this one and not the global. In tests and `pnpm render` it answers from `fixtures/`. |
| `now`, `today` | The clock, and the local date as `YYYY-MM-DD`. |
| `config` | What is set for all frames: time zone, language, place, people. |
| `remember(key, seconds, load)` | Fetch something once and keep it, for what never changes, such as yesterday's prices. |
| `store` | Storage of its own, for `ETag`s and the like. `src/sources/weather.ts` uses it. |

**Throw when something goes wrong.** Timeouts (10 s) and falling back to the last good answer are taken care of. An answer is shown for up to a day after it was fetched. When that is too long, say so with `stillGood`, as `electricity` does for yesterday's prices.

**Never put a setting's value in an error message.** Errors are shown on `/status`. An address with a key in it is a secret too.

Then:

1. If it has `secrets`, add them to `.dev.vars.example`, and to `cloudflare.bindings` in `package.json` so that the deploy button asks for them. Its `settings` need nothing more: the editor makes a form of them.
2. Save a real answer in `fixtures/` with made-up names in it, and serve it from `fixtureFetch` in `fixtures/index.ts`. Without that, `pnpm render` shows the widget without data.
3. Write tests for whatever `load` works out.
4. Describe it in [integrations.md](integrations.md): where the data comes from, its terms, and what the settings are.

## Drawing

`render` returns JSX that [satori](https://github.com/vercel/satori) turns into SVG. It looks like React, but there is no state and there are no hooks, and the CSS is a flexbox subset.

- Draw in `rect.w` × `rect.h` pixels. What is outside is cut off. A widget can be put in any box, also a far too small one, so work out how many lines fit: `Math.floor(rect.h / LINE_H)`.
- An element with more than one child needs `display: "flex"`.
- A style value must never be `undefined`. Leave the property out.
- Use the colours in `Color`. The panel has six and nothing in between.
- Use the sizes in `T`, and `Label`, `Line` and `Empty` from the kit, so that the board looks like one thing. For large type, `tight` gives the letter spacing: typefaces differ in how close they can go before the last character is cut. [Designing for the panel](layout.md#designing-for-the-panel) says why it looks the way it does.
- Draw shapes as SVG on whole pixels with `shape-rendering="crispEdges"`. A soft edge between two colours turns into specks.
- **The same data must give the same picture.** Every change makes the frame download and flash. Don't show the time, and use `ctx.window` (from this wake to the next) for what follows the time of day.
- Say something when there is nothing to show: `<Empty text={t.none} />`.

A widget that throws gets a message in its own box, and the rest of the board is drawn as usual. The error is on `/status` and in the Worker's log.

## What is tested without you doing anything

[`test/widgets.test.ts`](../test/widgets.test.ts) draws every widget in the list: on both frames, whichever way they stand, with its sources down, with nothing set up, in a box that is far too small, and on a photo. It checks that names are unique, that everything has a description and that every secret is in `.dev.vars.example`.
