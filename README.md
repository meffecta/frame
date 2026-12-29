# frame

A family board for the [paperlesspaper OpenPaper L](https://paperlesspaper.de/en/openpaper-l), the 13.3" six-colour e-paper frame.

- **Read from across the room.** The date and the temperature are large, and everything else is quiet black type on white.
- **The next 12 hours in one band.** Blue while the sun is up and black while it is down, with temperature, weather and rain hour by hour.
- **Everyone's day.** One row per family member with today and tomorrow, reminders in bold, and the coming days below.
- **A layout file.** What is shown, and where, is one JSON file: [docs/layout.md](docs/layout.md).
- **Agents can write on it.** Your assistant bots add notes, keep the shopping list, set the dinner plan or swap the layout over plain HTTP or MCP: [docs/agents.md](docs/agents.md).

It runs on Cloudflare's **Free plan**, as a single Worker. The frame wakes a few times a day, fetches a ready-made image and goes back to sleep.

| morning | evening | `layouts/kitchen.json` | `layouts/poster.json` |
|---|---|---|---|
| ![](docs/preview.png) | ![](docs/preview-evening.png) | ![](docs/layout-kitchen.png) | ![](docs/layout-poster.png) |

The images above are drawn from the example data in `fixtures/`.

## What you need

- An OpenPaper L running the **offline firmware**. Read [docs/device.md](docs/device.md) first, and back up the certificate partition before flashing.
- A Cloudflare account. The Free plan is enough.
- Node 22+ and pnpm, to work on it or deploy from your computer. The button below needs neither.

## Set up

```sh
pnpm install
cp .dev.vars.example .dev.vars   # fill in: location, calendars, people, password
pnpm render --live               # render with your real data → out/preview.png
pnpm dev                         # local Worker on http://localhost:8787
```

The comments in `.dev.vars.example` explain every setting. The important ones:

| setting | |
|---|---|
| `TIMEZONE`, `LOCALE` | e.g. `Europe/Stockholm`, `sv-SE` |
| `LATITUDE`, `LONGITUDE`, `MET_USER_AGENT` | weather from MET Norway. The User-Agent must contain your contact info |
| `CALENDARS` | `Name\|colour\|https://…ics`, separated by `;`. Use Google's secret iCal address |
| `PEOPLE` | `Alva\|red; Noah\|blue`, one row per person. Events are matched by calendar name or by the name in the title |
| `WAKE_TIMES` | when the frame refreshes, e.g. `06:00,12:00,17:00` |
| `FRAME_PASSWORD` | Basic auth for the image URL |
| `API_TOKEN` | optional: bearer token that lets agents update the frame ([docs/agents.md](docs/agents.md)) |
| `ELECTRICITY_AREA` | optional: `SE1`–`SE4`, for the electricity price widget |

## What it can show

Each of these is a widget you place in [`layout.json`](layout.json). The full reference is [docs/layout.md](docs/layout.md).

| widget | shows | data from |
|---|---|---|
| `scene` | the weather as a landscape, with temperature and rain outlook | MET Norway (yr.no), sun and moon computed locally |
| `date` | weekday, date, week, name day, public holidays in red | Svenska Dagar (Swedish locale) |
| `sun` | sunrise, sunset, daylight and how it changed since yesterday | computed locally |
| `hours` | the next 12 hours as a band of day and night: weather, temperature and rain, with sunrise and sunset | MET Norway |
| `weather`, `forecast` | the temperature now, large; the coming days | MET Norway |
| `people`, `upcoming` | each person's today and tomorrow; the days after | your iCal calendars |
| `notes`, `list`, `meals`, `countdown` | reminders, shopping list, dinner plan, days left to an occasion | your agents, through the API |
| `electricity` | today's spot price per hour, cheap hours in green | [Elpriset just nu.se](https://www.elprisetjustnu.se) |
| `text` | a fixed line | the layout file |

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/meffecta/frame)

The button copies this repo to your GitHub or GitLab account, asks for your settings and deploys. The settings are stored as encrypted secrets, not in the copy.

From your computer instead:

```sh
pnpm cf whoami                   # token from .env (CLOUDFLARE_API_TOKEN), or: pnpm cf login
pnpm deploy                      # Worker + Durable Object + cron
pnpm cf secret bulk .dev.vars    # your settings, as encrypted secrets
```

**Step-by-step guide: [docs/deploy.md](docs/deploy.md)** (account, settings, both ways to deploy, frame setup, troubleshooting).

Then set the frame's download URL to `https://frame.<you>.workers.dev/frame.bmp`, with HTTP user `frame` and your `FRAME_PASSWORD`, and its settings JSON URL to `https://frame.<you>.workers.dev/settings.json`.

## Endpoints

For the frame and for you, with Basic auth (`FRAME_USER` / `FRAME_PASSWORD`):

| | |
|---|---|
| `GET /frame.bmp` | what the frame fetches: 4-bit BMP, `ETag`, `X-OpenPaper-Sleep-Seconds` |
| `GET /settings.json` | what the frame should change about itself: password, address, rotation ([how](docs/deploy.md#changing-the-frames-own-settings)) |
| `GET /preview.png` | `?fresh=1` re-renders; `?style=device` shows pure palette colours |
| `GET /status` | JSON |
| `POST /refresh` | re-render now |

For agents, with `Authorization: Bearer <API_TOKEN>`:

| | |
|---|---|
| `GET /api`, `GET /api/openapi.json` | the tools and their inputs |
| `POST /api/tools/<name>` | run a tool, e.g. `add_note`, `add_list_items`, `set_meals`, `set_layout` |
| `POST /mcp` | the same tools as an MCP server |

## Development

```sh
pnpm render      # offline fixtures, fixed clock → out/preview.png
pnpm render --layout layouts/kitchen.json --now 2026-12-09T19:30:00Z
pnpm scenes      # the weather scene in ten kinds of weather → out/scenes.png
pnpm schema      # regenerate layout.schema.json and the widget reference
pnpm check       # typecheck + biome + tests
```

- [docs/deploy.md](docs/deploy.md): getting it running on Cloudflare
- [docs/layout.md](docs/layout.md): the layout file and every widget
- [docs/agents.md](docs/agents.md): the API and MCP server for assistant bots
- [docs/architecture.md](docs/architecture.md): how it fits together, and why
- [docs/integrations.md](docs/integrations.md): weather, calendars, people, and adding a new source
- [docs/device.md](docs/device.md): the frame's image format and HTTP contract, from the firmware source

## License

MIT. See [LICENSE](LICENSE).
