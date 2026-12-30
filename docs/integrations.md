# Integrations

Where the data on the board comes from. Each source is one file in [`src/sources/`](../src/sources), and is only loaded when a widget on the board asks for it. To add one, see [extending.md](extending.md).

## Weather: MET Norway (yr.no)

- `locationforecast/2.0/compact`. Free, no key needed. Terms: https://api.met.no/doc/TermsOfService
- **Requires** a `User-Agent` that identifies the app and gives contact info (**Content → Place and language** in the editor). Requests without one get blocked.
- Coordinates are rounded to 4 decimals, as the terms ask.
- We honour `Expires` (no refetch before it) and send `If-Modified-Since`.
- Symbol codes (`partlycloudy_day`, `lightrainshowersandthunder` …) map to our own flat icons in `src/render/icons.ts`. The yr artwork uses gradients and doesn't suit the panel.

## Finding a place: Open-Meteo

- https://open-meteo.com/en/docs/geocoding-api. No key. Free for non-commercial use, up to 10,000 searches a day; for a company's frame, fill in the numbers by hand or check their [terms](https://open-meteo.com/en/terms).
- Used only when someone presses **Find** under **Content → Place and language**. The name is sent to them by the Worker, and nothing else.
- The places are from [GeoNames](https://www.geonames.org) (CC BY 4.0). The editor names both next to what it found.

## The sun: computed locally

`src/astro.ts` works out sunrise, sunset and the sun's altitude from the place and the date. No service is involved. Sunrise and sunset are within a few minutes of the almanac, which is tested for Stockholm at both solstices.

## Almanac: Svenska Dagar

- https://sholiday.faboul.se, free, no key. Name days, public holidays ("röda dagar") and flag days.
- Only fetched when the language is Swedish. A month never changes, so each month is fetched once and kept.
- Used by the `date` widget (name day, holiday name, red on red days) and by `upcoming` and `forecast` (red dates).

## Electricity price: Elpriset just nu.se

- https://www.elprisetjustnu.se/elpris-api, free, no key. They ask for a link back; the README has one.
- Choose the area, `SE1`–`SE4`, under **Content → Place and language**. The day's prices come in quarter hours and are averaged per hour. A day is fetched once.
- These are spot prices: no VAT, grid fee or energy tax.
- School lunch menus: we found no open feed for Swedish schools, so that is left to agents. `set_meals` takes any text per day.

## Quote of the day: Zitat-Service

- https://api.zitat-service.de, free, no key. A collection kept by its users, checked by its administrators, in German and English. The code is [open source](https://github.com/muhme/quote_api).
- It gives a random quote, so one is fetched each day and kept. A few are tried until one is short, by someone known by name, and fit for a family's wall. The filter is a list of words in `src/sources/quote.ts`; it can't catch everything.
- **Swedish** is a list in `src/sources/quotes-sv.ts`, since we found no feed: mostly proverbs from Ordspråksboken (1865), picked by hand from [Swedish Wikiquote](https://sv.wikiquote.org/wiki/Svenska_ordspråk) (CC BY-SA). Every one is shown before any comes back, after about five months.
- It follows the language of the board, and is in English when that is neither Swedish nor German.

## From you and your agents

Notes, lists, the dinner plan, occasions to count down to and birthdays are not fetched from anywhere. You write them in the editor, under **Content**. Agents can change all but the birthdays through the API: see [agents.md](agents.md).

## Calendars: iCalendar feeds

- Any `.ics` address, added under **Content → Calendars**. For Google Calendar, use **"Secret address in iCal format"** (Settings → the calendar → Integrate calendar). It works without making the calendar public.
- The public address (`…/public/basic.ics`) only works once the calendar is shared publicly with full event details. Otherwise Google returns 404.
- Expansion uses ical.js. It handles `RRULE`/`RDATE`/`EXDATE`, moved or cancelled occurrences (`RECURRENCE-ID`, `STATUS:CANCELLED`), all-day and multi-day events, `TZID`s via the feed's `VTIMEZONE`, and floating times (read in the board's time zone).
- When one of several feeds fails, the others are still shown and the failure goes in the footer.

## People

Everyone with a colour under **Content → People** gets a row of their own. An event belongs to:

1. the person whose name **is the calendar's name** (a calendar called "Sam" is Sam's), else
2. every person **named in the title** as a whole word, case-insensitive, possessive -s allowed: "Fotboll Noah", "Majas tandläkare".
3. Nobody or everybody named → the shared row ("Alla").

A leading `Name:` / `Name och Name2 -` is removed from the shown title. All-day events and titles starting with `!` are shown as reminders. When nobody has a colour, each calendar becomes a row instead.
