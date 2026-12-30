# frame

A family board for the six-colour e-paper frames from paperlesspaper: the 13.3" [OpenPaper L](https://paperlesspaper.de/en/openpaper-l) and the 7.3" [OpenPaper 7](https://paperlesspaper.de/en/buy-7-inch-epaper-picture-frame).

See what it looks like and how to set it up at **[frame.meffecta.com](https://frame.meffecta.com)**.

- **Read from across the room.** The date and the temperature are large, and everything else is quiet black type on white.
- **The day as one line.** The next 12 hours run through the board, blue while the sun is up and black while it is down, with the temperature along the way.
- **Everyone's day.** One row per family member with today and tomorrow, and reminders in bold.
- **Yours to arrange.** Start from one of the example boards or your own idea: pull widgets onto a picture of the frame in the browser, with a photo of your own behind them. Underneath it is one JSON file: [docs/layout.md](docs/layout.md).
- **Large or small, upright or on its side.** The frame says which one it is and how it stands, and gets a board laid out for that. One deployment can serve one of each.
- **Agents can write on it.** Your assistant bots add notes, keep the shopping list, set the dinner plan or swap the layout over plain HTTP or MCP: [docs/agents.md](docs/agents.md).

It runs on Cloudflare's **Free plan**, as a single Worker. The frame wakes a few times a day, fetches a ready-made image and goes back to sleep.

| morning | evening | `layouts/today.json` | `layouts/kitchen.json` |
|---|---|---|---|
| ![](docs/preview.png) | ![](docs/preview-evening.png) | ![](docs/layout-today.png) | ![](docs/layout-kitchen.png) |

And on the OpenPaper 7:

| upright | on its side |
|---|---|
| <img src="docs/layout-7.png" width="300" alt=""> | <img src="docs/layout-7-landscape.png" width="500" alt=""> |

The images above are drawn from the example data in `fixtures/`.

## Arrange it

Open `https://frame.<you>.workers.dev/editor` and log in with `FRAME_USER` and your `EDITOR_PASSWORD`.

![The editor: widgets to add on the left, the frame in the middle, settings for the chosen widget on the right](docs/editor.png)

- **Pull** a widget onto the frame, move it, or pull the lines between widgets. The picture is drawn by the same code as the real one, with today's data.
- **Choose a photo** for the background. It is turned into the panel's six colours in your browser, where you can also move, fade and zoom it. The boxes the text stands on can be solid, see-through or gone, in white or black.
- **OpenPaper L** or **OpenPaper 7**, **Upright** or **On its side**: each has a layout of its own. The frame gets the one for what it is and how it stands.
- **Save to frame**, and it is there the next time the frame wakes.

## What you need

- An OpenPaper L or an OpenPaper 7 running the **offline firmware**. The OpenPaper 7 is supported from reading the firmware and has not been tried on a real one yet; if you have one, please say how it goes. Read [docs/device.md](docs/device.md) first, and back up the certificate partition before flashing.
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
| `FRAME_PASSWORD` | the frame's login, at least 12 characters |
| `EDITOR_PASSWORD` | your login for the editor, at least 12 characters and not the frame's. Without it the editor is off |
| `API_TOKEN` | optional: bearer token that lets agents update the frame ([docs/agents.md](docs/agents.md)) |
| `ELECTRICITY_AREA` | optional: `SE1`–`SE4`, for the electricity price widget |

## What it can show

Each of these is a widget you place in the editor or in [`layout.json`](layout.json). The full reference is [docs/layout.md](docs/layout.md).

| widget | shows | data from |
|---|---|---|
| `date` | weekday, date, week, name day, public holidays in red | Svenska Dagar (Swedish locale) |
| `sun` | sunrise, sunset, daylight and how it changed since yesterday | computed locally |
| `hours` | the next 12 hours as a band of day and night: weather, temperature and rain, with sunrise and sunset | MET Norway |
| `dayline` | the same 12 hours as a thin line, with the temperature every two hours | MET Norway |
| `weather`, `forecast` | the temperature now, large; the coming days | MET Norway (yr.no) |
| `people`, `upcoming` | each person's today and tomorrow; the days after | your iCal calendars |
| `notes`, `list`, `meals` | reminders, shopping list, dinner plan | your agents, through the API |
| `countdown` | days left to an occasion | the layout file, or your agents |
| `birthdays` | days left to the next birthday in the family, and congratulations on the day | the layout file |
| `electricity` | today's spot price per hour, cheap hours in green | [Elpriset just nu.se](https://www.elprisetjustnu.se) |
| `quote` | a new quote every day, in German, Swedish or English after `LOCALE` | [Zitat-Service](https://www.zitat-service.de), and a list of our own in Swedish |
| `text` | a fixed line | the layout file |
| `space` | nothing, so that the photo shows | |

Missing something? A widget is one file, and so is a data source: [docs/extending.md](docs/extending.md).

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
| `GET /editor` | arrange what the frame shows. Takes `EDITOR_PASSWORD` instead |
| `GET /preview.png` | `?frame=7` or `?frame=L` when you have both; `?fresh=1` re-renders; `?style=device` shows pure palette colours |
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
pnpm render --layout layout-landscape.json   # the frame on its side
pnpm render --layout layout-7.json           # the OpenPaper 7
pnpm render --layout layouts/kitchen.json --now 2026-12-09T19:30:00Z
pnpm schema      # regenerate layout.schema.json and the widget reference
pnpm check       # typecheck + biome + tests
```

- [docs/deploy.md](docs/deploy.md): getting it running on Cloudflare
- [docs/layout.md](docs/layout.md): the layout file and every widget
- [docs/extending.md](docs/extending.md): adding a widget or a data source
- [docs/agents.md](docs/agents.md): the API and MCP server for assistant bots
- [docs/architecture.md](docs/architecture.md): how it fits together, and why
- [docs/integrations.md](docs/integrations.md): where the data comes from: weather, calendars, people, prices
- [docs/device.md](docs/device.md): the frame's image format and HTTP contract, from the firmware source

## Contact

Questions, ideas, or a frame you have tried it on: write to [marcus@meffecta.com](mailto:marcus@meffecta.com).

## License

MIT. See [LICENSE](LICENSE).
