# The layout file

What a frame shows, and where, is decided by a layout: one JSON file. What is in the calendars, lists and so on is not in it; that is content, which all frames share. There are three ways to change it:

- **In the browser**, at `/editor` on your Worker. No deploy, and nothing below is needed. **Copy as a file** gives you the JSON.
- **In the repo**, in [`layouts/standard/`](../layouts/standard): `portrait.json` for the frame standing upright and `landscape.json` for the frame on its side. For the OpenPaper 7: `7-portrait.json` and `7-landscape.json`. Look at the result with `pnpm render`, and deploy.
- **By an agent**, through the API (see [agents.md](agents.md)).

The files in the repo are the standard layouts, one for each model and each of upright and on its side. They are always there. One that has been changed in the editor or by an agent goes before its file, until you choose **Back to how it came** or an agent calls `remove_layout`.

```json
{
  "$schema": "../../layout.schema.json",
  "name": "Family",
  "theme": { "font": "Inter", "accent": "red" },
  "margin": 64,
  "gap": 64,
  "rows": [
    { "height": 256, "widgets": [{ "type": "date", "span": 3 }, { "type": "weather", "span": 2, "align": "right" }] },
    { "height": 130, "bleed": true, "widgets": [{ "type": "dayline" }] },
    { "height": "fill", "widgets": [{ "type": "people" }] }
  ]
}
```

That is the standard board, Family. The examples in [`layouts/`](../layouts) are other places to begin. The editor has them all under **Start from**:

| file | |
|---|---|
| `today.json`, `today-landscape.json` | the next 12 hours as a band of day and night, everyone's day, the coming days and notes |
| `kitchen.json` | dinner plan, shopping list, countdown and electricity price |
| `minimal.json` | the weather in the middle, the coming days and everyone's day |
| `photo.json`, `photo-landscape.json` | room for a photo of your own |
| `photo-7.json`, `photo-7-landscape.json` | the same for the OpenPaper 7, with only the date and the weather under it |

| `layouts/standard/portrait.json` | `layouts/today.json` | `layouts/kitchen.json` | `layouts/minimal.json` |
|---|---|---|---|
| ![](preview.png) | ![](layout-today.png) | ![](layout-kitchen.png) | ![](layout-minimal.png) |

## How a layout is read

The board is this large, in the pixels a layout counts in:

| | upright | on its side |
|---|---|---|
| OpenPaper L | 1200 × 1600 | 1600 × 1200 |
| OpenPaper 7 | 600 × 1000 | 1000 × 600 |

The OpenPaper 7 really has 480 × 800. Everything on it is drawn at 0.8, so that a widget and its text are about as large as on the L and the same widgets fit.

A layout is a stack of **rows**, top to bottom. Each row holds one or more **widgets** side by side.

| field | values | default | |
|---|---|---|---|
| `name` | text | | A label for people. Not drawn. |
| `frame` | `"L"` `"7"` | `"L"` | Which model it is made for: the OpenPaper L or the OpenPaper 7. |
| `orientation` | `"portrait"` `"landscape"` | `"portrait"` | Which way up the frame stands when this layout is shown. |
| `background` | the id of a photo | | Set by the editor. See [A photo behind it](#a-photo-behind-it). |
| `boxes` | 0–100 | `100` | On a photo: how much of it the boxes behind the widgets hide, in percent. `0` is no boxes. |
| `theme.font` | `"Inter"` `"Jost"` | `"Inter"` | Inter is neutral. Jost is geometric, in the Futura tradition. |
| `theme.accent` | `"red"` `"blue"` `"green"` `"yellow"` `"black"` | `"red"` | Colour for emphasis, such as the countdown. |
| `margin` | 0–160 | `56` | Space at the sides and bottom, and above the first row. |
| `gap` | 0–120 | `28` | Space between rows, and between widgets in a row. |
| `rows` | 1–12 rows | required | |

Each row:

| field | values | default | |
|---|---|---|---|
| `height` | pixels (20–1600), or `"fill"` | required | `"fill"` rows share what is left over. Use one. |
| `bleed` | `true` `false` | `false` | Run edge to edge, ignoring the side margins (and the top margin on the first row). Made for `hours` and `space`. |
| `rule` | `true` `false` | `false` | Draw a thin line above the row. |
| `widgets` | 1–6 widgets | required | |

Each widget has a `type`, an optional `span`, and its own options (below). `span` is the widget's share of the row's width: with spans 3 and 2, the row is split 60/40.

The heights must add up: margins + gaps + fixed rows may not exceed the height of the board. If they do, or if something else is wrong, the problem is written at the bottom of the image and on `/status`, and `pnpm render --layout` prints it.

### Which frame shows it, and when

A layout has a name and belongs to no frame. It is made for one model, standing upright or on its side (`frame` and `orientation` in the file), and any frame like that can show it. When it is changed, it changes on all of them.

What a frame shows is set on the frame, under **Frames** in the editor or by an agent with `set_schedule`:

- **One layout for all the time.** Until another is chosen, that is the standard one: the file in the repo, or what has been saved in its place.
- **Others at certain times**, up to eight: weekdays 05:00–12:00, weekends 05:00–23:00, all day on Sundays. They take the place of the first one. They must not overlap. One that ends at an earlier hour than it starts goes on into the next day, and its days are the ones it starts on.

The frame also wakes when such a time starts and when it ends, which costs a little battery.

There are four ways to stand: upright, upside down, on its side and on its other side. Each can have its own choice of layouts. Upside down and on its other side show the same as the right way up until they do. After that, turning the frame over shows something else.

When the frame has been turned, the new image is there the next time it wakes. With **Wake when it is moved** switched on in the frame's settings, that is when you turn it. Otherwise it is at its next time, or when you press its button. With turning switched off it always gets what is set for upright.

![layouts/standard/landscape.json](layout-landscape.png)

| `layouts/standard/7-portrait.json` | `layouts/standard/7-landscape.json` |
|---|---|
| <img src="layout-7.png" width="300" alt=""> | <img src="layout-7-landscape.png" width="500" alt=""> |

### Black or white, box or no box

Every widget that is text on paper has two more options, so they are not repeated in the reference below:

| option | values | default | |
|---|---|---|---|
| `ink` | `"black"` `"white"` | `"black"` | Colour of the text. White text stands on a black box. |
| `box` | `true` `false` | `true` | Only matters on a photo: a box behind the widget, as solid as `boxes` says. Without it the text stands on the photo with a thin outline. |

### A photo behind it

Choose the photo in the editor. The browser crops it and turns it into dots of the panel's six colours, and only then is it sent to your Worker, together with a smaller copy of the photo so that you can change the crop later. Nothing is sent anywhere else.

The photo shows in the margins, between the boxes, behind widgets with `"box": false`, and wherever there is a `space` widget. With `boxes` under 100 it shows through the boxes too; in the editor that is **Behind the text**. The panel has no see-through paper, so photo and paper are blended and made into dots, and the text keeps a thin outline. A photo can be used on any frame, and is cropped for each. `background` is the id of a photo cropped for one model and one way up, so a layout with a photo cannot be moved to another deployment.

## Trying a layout

```sh
pnpm render                                  # the standard one with example data → out/preview.png
pnpm render --layout layouts/kitchen.json    # another file
pnpm render --layout layouts/standard/landscape.json   # the frame on its side
pnpm render --layout layouts/standard/7-portrait.json  # the OpenPaper 7
pnpm render --now 2026-12-09T19:30:00Z       # another time of day
pnpm render --state none                     # nothing from agents: every widget's empty state
pnpm render --content frame-2026-12-09.json  # your own calendars and weather, from a file exported in the editor
```

Editors that understand JSON Schema (VS Code does) complete widget names and options as you type, because of the `$schema` line.

To use one of the example layouts, choose it in the editor. Or copy it over `layouts/standard/portrait.json` (and change its `$schema` to `../../layout.schema.json`), then `pnpm deploy`.

## Widgets

<!-- widgets:start (generated by `pnpm schema`, do not edit by hand) -->

### `date`

Weekday and date, week number and name day. Red on Sundays and public holidays, as in a Swedish almanac.

Data: almanac (only when the language is Swedish).

| option | values | default | |
|---|---|---|---|
| `align` | `"left"` `"center"` | `"left"` | Where the text sits in its box. |

### `weather`

Current weather in type. In a box under 320 pixels high: the temperature large and the rain summary under it, to stand next to the date. In a higher one also an icon, today's high and low, and wind.

Data: weather (set the place; set contact for the weather service).

| option | values | default | |
|---|---|---|---|
| `align` | `"left"` `"center"` `"right"` | `"center"` | Where the block sits in its box. |

### `dayline`

The next 12 hours as a thin line, blue while the sun is up and black while it is down, with a temperature every two hours, or three where it is narrow. Best as a full-width row with bleed.

Data: weather (set the place; set contact for the weather service).

No options.

### `hours`

The next 12 hours as a band, blue while the sun is up and black while it is down: temperature every two hours and a bar for each hour with rain or snow. Best as a full-width row with bleed.

Data: weather (set the place; set contact for the weather service).

| option | values | default | |
|---|---|---|---|
| `icons` | `true` `false` | `true` | Show the weather as an icon above each temperature. |

### `forecast`

The coming days: weekday, icon, high and low.

Data: weather (set the place; set contact for the weather service), almanac (only when the language is Swedish).

| option | values | default | |
|---|---|---|---|
| `days` | number, 2–7 | `4` | How many days, starting tomorrow. |

### `sun`

Sunrise, sunset and hours of daylight, with the change since yesterday.

Setup: set the place.

| option | values | default | |
|---|---|---|---|
| `align` | `"left"` `"right"` `"center"` | `"right"` | Where the text sits in its box. |

### `people`

One row per person with today and tomorrow side by side. Reminders (all-day events, titles starting with '!', notes for a person) are in bold.

Data: calendar (add a calendar), weather (set the place; set contact for the weather service). Setup: add people or a calendar.

| option | values | default | |
|---|---|---|---|
| `who` | list of texts, up to 30 characters | `[]` | Only the days of these people. Empty: of everyone. |
| `compact` | `true` `false` | `false` | A plain list for each day, with only those who have something to do. A narrow box always gets it. |

### `upcoming`

The days after tomorrow, one line each.

Data: calendar (add a calendar), almanac (only when the language is Swedish), weather (set the place; set contact for the weather service).

| option | values | default | |
|---|---|---|---|
| `who` | list of texts, up to 30 characters | `[]` | Only what is coming up of these people. Empty: of everyone. |
| `title` | text, up to 40 characters |  | Heading. Defaults to 'Kommande' / 'Coming up'. |
| `weather` | `true` `false` | `true` | Show each day's forecast next to the date. |

### `notes`

Notes for everyone, and recurring ones on their day and the day before (notes for one person appear in that person's row instead).

Data: under Content in the editor. Agents can change it too.

| option | values | default | |
|---|---|---|---|
| `title` | text, up to 40 characters |  | Heading. Defaults to 'Kom ihåg' / 'Remember'. |
| `max` | number, 1–8 | `3` | Most notes to show. Fewer are shown if the box is short. |

### `list`

One of the lists under Content, for example the shopping list.

Data: under Content in the editor. Agents can change it too.

| option | values | default | |
|---|---|---|---|
| `list` | text | `"shopping"` | Which list to show. |
| `title` | text, up to 40 characters |  | Heading. Defaults to the list's own title. |

### `meals`

The dinner plan for the coming days.

Data: under Content in the editor. Agents can change it too.

| option | values | default | |
|---|---|---|---|
| `title` | text, up to 40 characters |  | Heading. Defaults to 'Middag' / 'Dinner'. |
| `days` | number, 1–7 | `4` | How many days to list, starting today. |

### `countdown`

Days left to an occasion under Content: one you choose, or the nearest.

Data: under Content in the editor. Agents can change it too.

| option | values | default | |
|---|---|---|---|
| `occasion` | text |  | Which one. Without it: the nearest. |
| `max` | number, 1–4 | `1` | How many, when none is chosen: the nearest one large, the rest as lines under it. |

### `birthdays`

Days left to the next birthday among the people under Content. On the day it congratulates.

| option | values | default | |
|---|---|---|---|
| `who` | list of texts, up to 30 characters | `[]` | Only the birthdays of these people. Empty: of everyone. |
| `age` | `true` `false` | `true` | Say how old they turn. |

### `electricity`

Today's electricity spot price per hour, with the cheapest hours in green. Swedish price areas.

Data: electricity (set electricity area).

| option | values | default | |
|---|---|---|---|
| `title` | text, up to 40 characters |  | Heading. Defaults to 'Elpris' / 'Electricity'. |

### `qr`

A code to point a phone at. It joins your WiFi, from Content, or opens an address.

| option | values | default | |
|---|---|---|---|
| `address` | text, up to 200 characters |  | What it opens, such as example.com. Without one it joins the WiFi network. |
| `network` | text |  | Which one, when there is no address. Without it: the first. |
| `label` | text, up to 60 characters |  | What it says with the code. Without one: the network's name, or the address. |
| `labelPlace` | `"beside"` `"under"` `"none"` | `"beside"` | Where the label is. In a narrow box it goes under the code. |
| `align` | `"left"` `"center"` `"right"` | `"left"` | Where the code sits in its box. |

### `quote`

A quote and who said it, a new one every day, as large as the box allows. Follows the language of the board: German, Swedish (mostly proverbs), or else English.

Data: quote of the day.

| option | values | default | |
|---|---|---|---|
| `align` | `"left"` `"center"` `"right"` | `"left"` | Where the text sits in its box. |

### `text`

A fixed line of text.

| option | values | default | |
|---|---|---|---|
| `text` | text, up to 200 characters | required | What to write. |
| `size` | number, 20–200 | `40` | Font size in pixels. |
| `weight` | `400` `500` `600` `700` | `500` | 400 is regular, 700 bold. |
| `align` | `"left"` `"center"` `"right"` | `"left"` | Where the text sits in its box. |
| `color` | `"red"` `"blue"` `"green"` `"yellow"` `"black"` | `"black"` | Paints the text. Black follows the text colour. |

### `space`

Nothing. Leaves room, which is where a background photo shows.

No options.

<!-- widgets:end -->

## Designing for the panel

- **Six colours, nothing in between.** Black, white, red, yellow, blue, green. There are no greys and no tints, so a layout works through size, weight and space, not through shading.
- **Let one thing be loud.** On the standard board it is the date and the temperature. In `layouts/today.json` it is the wide band with the next 12 hours. The rest is quiet black type on white.
- **Colour means something.** A dot says whose it is, red says Sunday or public holiday, blue and black say day and night. Nothing is coloured for decoration.
- **No illustrations.** The weather is type and small icons.
- **Few sizes.** Body text, small text and one display size (`T` in [`src/kit/ui.tsx`](../src/kit/ui.tsx)). Weight does the rest: bold for headings, names and reminders.
- **Read it from across the room.** Body text is 28 px, which is a line about 5 mm high on either frame. Don't go below 22 px.
- **The frame changes a few times a day**, not every minute. Nothing on it shows the time.
- A row that is too short for its content cuts lines off at the bottom. Lists and the people rows say "+2 till" instead of squeezing.

## Another example

A weather-first layout with the coming days and a countdown:

```json
{
  "name": "Weather first",
  "theme": { "font": "Jost", "accent": "blue" },
  "margin": 72,
  "gap": 32,
  "rows": [
    { "height": 420, "widgets": [{ "type": "weather" }] },
    { "height": 108, "widgets": [{ "type": "date", "span": 3 }, { "type": "countdown", "span": 2 }] },
    { "height": 170, "widgets": [{ "type": "hours" }] },
    { "height": 190, "rule": true, "widgets": [{ "type": "forecast", "days": 6 }] },
    { "height": "fill", "rule": true, "widgets": [{ "type": "upcoming", "weather": false }, { "type": "notes", "max": 6 }] }
  ]
}
```

## Adding a widget

A widget is one file, and one line in a list: [extending.md](extending.md).
