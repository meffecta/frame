# frame

A family board for the [paperlesspaper OpenPaper L](https://paperlesspaper.de/en/openpaper-l), the 13.3" six-colour e-paper frame. It shows the weather, including whether rain or snow is coming in the next 12 hours. For each family member it shows what's on today and tomorrow, with reminders highlighted. A list of the coming days sits below.

It runs as a single Cloudflare Worker. The frame wakes a few times a day, fetches a ready-made image and goes back to sleep.

![preview](docs/preview.png)

## What you need

- An OpenPaper L running the **offline firmware**. Read [docs/device.md](docs/device.md) first, and back up the certificate partition before flashing.
- A Cloudflare account on **Workers Paid** ($5/month). Rendering a 1200×1600 image needs more than the Free plan's 10 ms of CPU.
- Node 22+ and pnpm.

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

## Deploy

**Step-by-step guide: [docs/deploy.md](docs/deploy.md)** (account, API token, settings, deploy, frame setup, troubleshooting). In short:

```sh
pnpm cf whoami                   # token from .env (CLOUDFLARE_API_TOKEN), or: pnpm cf login
pnpm deploy                      # Worker + KV namespace + cron
pnpm cf secret bulk .dev.vars    # your settings, as encrypted secrets
```

Then set the frame's download URL to `https://frame.<you>.workers.dev/frame.bmp`, with HTTP user `frame` and your `FRAME_PASSWORD`.

## Endpoints

All of them use Basic auth.

| | |
|---|---|
| `GET /frame.bmp` | what the frame fetches: 4-bit BMP, `ETag`, `X-OpenPaper-Sleep-Seconds` |
| `GET /preview.png` | `?fresh=1` re-renders; `?style=device` shows pure palette colours |
| `GET /status` | JSON |
| `POST /refresh` | re-render now |

## Development

```sh
pnpm render      # offline fixtures, fixed clock → out/preview.png
pnpm check       # typecheck + biome + tests
```

- [docs/deploy.md](docs/deploy.md): getting it running on Cloudflare
- [docs/architecture.md](docs/architecture.md): how it fits together, and why
- [docs/integrations.md](docs/integrations.md): weather, calendars, people, and adding a new source
- [docs/device.md](docs/device.md): the frame's image format and HTTP contract, from the firmware source

## License

MIT. See [LICENSE](LICENSE).
