# Integrations

## Adding a source

1. Create `src/sources/<name>.ts` that exports a `Source<T>` (`src/sources/types.ts`):
   - `id`: a short key, which is also the KV `lastgood:<id>` key.
   - `disabledReason(config)`: return a human-readable string when a setting is missing. It's shown in the footer and on `/status`.
   - `load(ctx)`: fetch and normalise. Throw on failure. The pipeline handles the timeout (`timeoutMs`, default 10 s), and falls back to the last good result (marked stale, for up to 24 h).
   - Use `ctx.fetch` rather than global `fetch`, so tests and `pnpm render` can serve fixtures.
   - Use `ctx.store` for HTTP caching if the upstream wants it (see `yr.ts`).
   - Set `optional: true` for extras, so nothing is written on the image when the source isn't set up.
2. Register it in `src/sources/index.ts`. Its data then appears, typed, as `ctx.data.<key>` in every widget.
3. Add any settings to `RawConfig`/`Config` in `src/config.ts` and to `.dev.vars.example`.
4. Add a fixture under `fixtures/` and serve it from `fixtureFetch` in `fixtures/index.ts`.
5. Draw it: either in an existing widget, or as a new one (see "Adding a widget" in [layout.md](layout.md)).
6. Add a footer label in `buildNotices` (`src/pipeline.ts`) and the i18n strings.
7. `pnpm render`, look at `out/preview.png`, then `pnpm check`.

## Weather: MET Norway (yr.no)

- `locationforecast/2.0/compact`. Free, no key needed. Terms: https://api.met.no/doc/TermsOfService
- **Requires** a `User-Agent` that identifies the app and gives contact info (`MET_USER_AGENT`). Requests without one get blocked.
- Coordinates are rounded to 4 decimals, as the terms ask.
- We honour `Expires` (no refetch before it) and send `If-Modified-Since`.
- Symbol codes (`partlycloudy_day`, `lightrainshowersandthunder` …) map to our own flat icons in `src/render/icons.ts`. The yr artwork uses gradients and doesn't suit the panel.

## Sun and moon: computed locally

`src/astro.ts` works out sunrise, sunset, the sun's altitude and the moon's phase from `LATITUDE`/`LONGITUDE` and the date. No service is involved. Sunrise and sunset are within a few minutes of the almanac, which is tested for Stockholm at both solstices.

The scene uses these for the **wake window**, the hours the image will be on the wall: night if less than 40% of the window is daylight, else day with the sun where it stands in the middle of the lit part.

Snow on the ground is a guess, because met.no's compact forecast has no snow depth: it is drawn when it is snowing, or when it is −1° or colder in November to March (May to September south of the equator).

## Almanac: Svenska Dagar

- https://sholiday.faboul.se, free, no key. Name days, public holidays ("röda dagar") and flag days.
- Only fetched when `LOCALE` is Swedish. A month never changes, so each month is fetched once and kept in KV.
- Used by the `date` widget (name day, holiday name, red on red days), by `upcoming` and `forecast` (red dates), and by the scene (the flag is up on flag days).

## Electricity price: Elpriset just nu.se

- https://www.elprisetjustnu.se/elpris-api, free, no key. They ask for a link back; the README has one.
- Set `ELECTRICITY_AREA` to `SE1`–`SE4`. The day's prices come in quarter hours and are averaged per hour. A day is fetched once.
- These are spot prices: no VAT, grid fee or energy tax.
- School lunch menus: we found no open feed for Swedish schools, so that is left to agents. `set_meals` takes any text per day.

## From agents

Notes, lists, the dinner plan and countdowns are not fetched from anywhere. Agents put them there through the API: see [agents.md](agents.md).

## Calendars: iCalendar feeds

- Any `.ics` URL. For Google Calendar, use **"Secret address in iCal format"** (Settings → the calendar → Integrate calendar). It works without making the calendar public.
- The public address (`…/public/basic.ics`) only works once the calendar is shared publicly with full event details. Otherwise Google returns 404.
- Expansion uses ical.js. It handles `RRULE`/`RDATE`/`EXDATE`, moved or cancelled occurrences (`RECURRENCE-ID`, `STATUS:CANCELLED`), all-day and multi-day events, `TZID`s via the feed's `VTIMEZONE`, and floating times (read in `TIMEZONE`).
- When one of several feeds fails, the others are still shown and the failure goes in the footer.

## People

`PEOPLE=Name|colour; …` gives one row per person. An event belongs to:

1. the person whose name **is the calendar's name** (`CALENDARS=Sam|green|https://…`), else
2. every person **named in the title** as a whole word, case-insensitive, possessive -s allowed: "Fotboll Noah", "Majas tandläkare".
3. Nobody or everybody named → the shared row ("Alla").

A leading `Name:` / `Name och Name2 -` is removed from the shown title. All-day events and titles starting with `!` are shown as reminders. With `PEOPLE` empty, each calendar becomes a row instead.
