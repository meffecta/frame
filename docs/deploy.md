# Deploying to Cloudflare

You end up with a URL like `https://frame.<you>.workers.dev/frame.bmp` that your frame fetches a few times a day. Cloudflare's Free plan is enough.

## With the button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/meffecta/frame)

1. Sign in to Cloudflare, or [sign up](https://dash.cloudflare.com/sign-up).
2. Connect GitHub or GitLab. You get your own copy of this repo, and every push to it deploys.
3. Fill in the settings. The table in [step 3 below](#3-your-settings) explains the ones that matter. Only `FRAME_PASSWORD` is required, and the rest can be changed later under **Workers & Pages → frame → Settings → Variables and Secrets**.
4. Deploy, then continue at [step 5](#5-check-its-running).

The rest of this page is the same thing from your computer.

## 1. Cloudflare account

1. Sign up at https://dash.cloudflare.com/sign-up (free).
2. Open **Workers & Pages** once and pick your `workers.dev` subdomain if asked. It becomes part of the URL.

What it uses of the Free plan's daily allowance: about 100 of 100,000 requests, and well under 1% of the Durable Object time and writes.

## 2. An API token for deploying

Either log in interactively with `pnpm cf login` (it opens a browser) and skip to step 3, or create a token. A token is better for scripts and agents:

1. Go to https://dash.cloudflare.com/profile/api-tokens → **Create Token**.
2. Pick the template **"Edit Cloudflare Workers"**. It covers Workers scripts and the workers.dev subdomain.
   - Under *Account Resources*, choose your account.
   - Under *Zone Resources*, choose *All zones* (or a specific zone if you'll use a custom domain).
3. Create it, then put it in `.env` in the project root. The file is git-ignored.

   ```sh
   CLOUDFLARE_API_TOKEN=xxxxxxxx
   # optional, if the token can see more than one account:
   # CLOUDFLARE_ACCOUNT_ID=xxxxxxxx
   ```

   (`CLOUDFLARE_API_TOKEN_AGENT` works too.) `pnpm cf …` loads `.env` and runs Wrangler with it.

4. Check it:

   ```sh
   pnpm cf whoami
   ```

## 3. Your settings

```sh
cp .dev.vars.example .dev.vars
```

Fill in `.dev.vars`. Every setting is explained in the file. The minimum is:

| setting | example |
|---|---|
| `TIMEZONE` | `Europe/Stockholm` |
| `LOCALE` | `sv-SE` |
| `LATITUDE`, `LONGITUDE` | `59.3293`, `18.0686` (right-click a spot in Google Maps to copy them) |
| `MET_USER_AGENT` | `familyframe/1.0 you@example.com`. met.no requires contact info |
| `CALENDARS` | `Familj\|black\|https://calendar.google.com/calendar/ical/…/basic.ics` |
| `PEOPLE` | `Alva\|red; Noah\|blue; Sam\|green; Maja\|yellow` |
| `FRAME_PASSWORD` | a long random string, at least 12 characters: `openssl rand -base64 18` |
| `EDITOR_PASSWORD` | another long random string, to open the editor with |

Optional: `API_TOKEN` (`openssl rand -hex 24`) lets your assistant bots update the frame, see [agents.md](agents.md). `ELECTRICITY_AREA` (`SE1`–`SE4`) feeds the electricity widget.

**Google Calendar URL.** Open Google Calendar → ⚙ Settings → click the calendar under *Settings for my calendars* → *Integrate calendar* → copy **Secret address in iCal format**.

- That address works without making the calendar public. Treat it like a password.
- The *Public address* only works once the calendar is shared publicly with all event details. Otherwise Google returns 404.

Check the result before deploying:

```sh
pnpm render --live      # writes out/preview.png. Open it.
```

The footer lists anything that's missing or failing.

## 4. Deploy

```sh
pnpm deploy                      # uploads the Worker, creates the Durable Object, starts the cron
pnpm cf secret bulk .dev.vars    # uploads your settings as encrypted secrets
```

- `pnpm deploy` prints your URL, e.g. `https://frame.<you>.workers.dev`.
- Changing secrets doesn't need a redeploy. Run `pnpm cf secret bulk .dev.vars` again after editing `.dev.vars`.

## 5. Check it's running

Use your `FRAME_USER` (default `frame`) and `FRAME_PASSWORD`:

```sh
curl -u frame:PASSWORD https://frame.<you>.workers.dev/status
```

- `/status` should show `"state": "ok"` for weather and calendar. It also shows, under `frames`, which layout is drawn for each frame, and whether the agent API is on.
- Open `https://frame.<you>.workers.dev/preview.png?fresh=1` in a browser. It asks for the same user and password and shows the image the frame will get. Before a frame has called, that is the OpenPaper L; add `&frame=7` for the OpenPaper 7.
- `pnpm cf tail` streams live logs. You'll see a `refresh` line every 15 minutes and a `frame-wake` line each time the frame fetches.

## 6. Point the frame at it

The frame needs the **offline firmware**. Read [device.md](device.md) first, and back up the certificate partition before flashing.

In the [offline firmware web UI](https://paperlesspaper.github.io/paperlesspaper-firmware-offline/) (Chrome or Edge, over Bluetooth):

| field | value |
|---|---|
| WLAN | your WiFi |
| Download URL | `https://frame.<you>.workers.dev/frame.bmp` (max 128 characters) |
| Settings JSON URL | `https://frame.<you>.workers.dev/settings.json`. Optional: lets you [change the frame later](#changing-the-frames-own-settings) without Bluetooth |
| HTTP user | `frame` |
| HTTP password | your `FRAME_PASSWORD` |

The first image appears within a minute. After that, the frame wakes at your `WAKE_TIMES` (default 06:00, 12:00 and 17:00). Press its button once to update sooner: Bluetooth is on for 30 seconds, then it fetches the image, and a new one is on the wall after about a minute and a half.

## Changing what the frame shows

Open `https://frame.<you>.workers.dev/editor`, log in with `FRAME_USER` and your `EDITOR_PASSWORD`, and arrange it there. No deploy is needed.

Or edit [`layout.json`](../layout.json) and [`layout-landscape.json`](../layout-landscape.json), or the `layout-7` files for the OpenPaper 7 (the format is in [layout.md](layout.md)), check with `pnpm render --live`, and run `pnpm deploy`. What has been saved in the editor goes before the files. An agent with the `API_TOKEN` can also replace the layout on the running frame with `set_layout`; `reset_layout` goes back to the file.

## Changing the frame's own settings

Once the frame has the settings JSON URL, it reads `/settings.json` at every wake, just before the image. Put any of these in `.dev.vars` and upload them with `pnpm cf secret bulk .dev.vars`:

| setting | what the frame does |
|---|---|
| `FRAME_NEW_PASSWORD` | logs in with this password from now on |
| `FRAME_NEW_URL` | fetches its image from this address from now on |
| `MOTION_WAKEUP` | `true`: also updates when it is moved |
| `AUTO_ROTATION` | `false`: the image is always upright, however the frame stands |

The frame keeps what it has been told. Removing a setting leaves the frame as it is, so to undo one, set the opposite. Removing a line from `.dev.vars` doesn't remove the uploaded secret either; `pnpm cf secret delete <NAME>` does.

**A new password.** Until you finish, both passwords work.

1. Set `FRAME_NEW_PASSWORD` and upload.
2. Wait for the next wake, or press the frame's button once and wait a minute. `/status` then shows `"password": "new"` under the frame's `device`.
3. Put the new password in `FRAME_PASSWORD`, remove the `FRAME_NEW_PASSWORD` line and upload.
4. `pnpm cf secret delete FRAME_NEW_PASSWORD`

If the old password has leaked, set the new one over Bluetooth instead: whoever has the old one can read `/settings.json` too.

**A new address.** This works once, and a wrong address can only be corrected over Bluetooth. The frame sends its login to `/settings.json` only while that file is on the same server as the image, so after the move it no longer reads the old one.

1. Get the new address running with the same user and password, and open its `/preview.png` to check.
2. Set `FRAME_NEW_URL` to the new `…/frame.bmp` on the **old** Worker and upload.
3. When the new address shows the frame's `device` in `/status`, the old Worker can go.
4. Next time you're at the frame, set the new settings JSON URL over Bluetooth.

## Updating

```sh
git pull && pnpm install && pnpm check && pnpm deploy
```

## Troubleshooting

| symptom | cause |
|---|---|
| `503 FRAME_PASSWORD is not set` | secrets not uploaded yet: `pnpm cf secret bulk .dev.vars`. Or the password is too short |
| `503 EDITOR_PASSWORD is not set` on `/editor` | add it to `.dev.vars` and upload the secrets again. It also has to be 12 characters or more, and not the frame's password |
| `401` on the frame | the HTTP user/password in the frame's settings doesn't match |
| the frame ignores a changed setting | `/status` → `settingsLastRead` under the frame. `null` means the frame has no settings JSON URL, or it is on another server than the image |
| footer "Kalender otillgänglig" | the calendar URL fails. Check it with `curl -I '<url>'`; a 404 means the calendar isn't public, so use the secret address |
| footer "Väder: set …" | `LATITUDE`/`LONGITUDE`/`MET_USER_AGENT` missing |
| `Error 1102` | over the CPU limit. Work belongs in the Durable Object (`src/worker/frame-do.ts`), not in `src/index.ts` |
| a line starting "Layout:" at the bottom of the image | the layout doesn't fit or isn't valid. `pnpm render --layout <file>` prints the same problems |
| `503 API_TOKEN is not set` on `/api` or `/mcp` | add `API_TOKEN` (16+ characters) to `.dev.vars` and upload the secrets again |
| an agent's note doesn't appear | the frame shows it at its next wake. `/preview.png` shows the image that is waiting |
| frame shows an old image | `/status` → `render.renderedAt` under the frame; `curl -X POST -u frame:PASSWORD …/refresh` forces a render |
| `/preview.png` is right, but the frame keeps its old image | Check the batteries first: `batteryMv` in `/status`, under the frame's `device`. Below 4000 they are empty or missing, and without USB power the frame goes straight back to sleep. Then [force a redraw](#forcing-a-redraw) |
| events land in "Alla" instead of a person | the title must contain the person's name as a word, or the calendar must be named after the person (see [integrations.md](integrations.md#people)) |

### Forcing a redraw

The frame skips an image it believes it is already showing, and it doesn't notice if the panel failed to draw it. Pressing the button twice makes it download and draw again:

1. Press the button once and wait for the LED to light up, about a second. A second press before that isn't counted.
2. Press once more, within three seconds of the first.
3. Leave it alone for a minute. The panel flickers for about half of that.

Don't press five times in a row: that erases the frame's settings, including the Wi-Fi.
