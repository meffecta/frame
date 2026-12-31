# Deploying to Cloudflare

You end up with a URL like `https://frame.<you>.workers.dev/frame.bmp` that your frames fetch a few times a day. Cloudflare's Free plan is enough.

## With the button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/meffecta/frame)

1. Sign in to Cloudflare, or [sign up](https://dash.cloudflare.com/sign-up).
2. Connect GitHub or GitLab. You get your own copy of this repo, and every push to it deploys.
3. Fill in the passwords. The table in [step 3 below](#3-your-passwords) explains them. They can be changed later under **Workers & Pages → frame → Settings → Variables and Secrets**.
4. Deploy, then continue at [step 5](#5-fill-it-in).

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

## 3. Your passwords

```sh
cp .dev.vars.example .dev.vars
```

Only what opens the system is set here. Everything else is set in the editor, once it is running.

| secret | |
|---|---|
| `FRAME_PASSWORD` | what the frames log in with: a long random string, at least 12 characters. `openssl rand -base64 18` |
| `EDITOR_PASSWORD` | another long random string, to open the editor with |
| `API_TOKEN` | optional: lets your assistant bots update the frames, see [agents.md](agents.md). `openssl rand -hex 24` |

## 4. Deploy

```sh
pnpm deploy                      # uploads the Worker, creates the Durable Object, starts the cron
pnpm cf secret bulk .dev.vars    # uploads your passwords as encrypted secrets
```

- `pnpm deploy` prints your URL, e.g. `https://frame.<you>.workers.dev`.
- Changing secrets doesn't need a redeploy. Run `pnpm cf secret bulk .dev.vars` again after editing `.dev.vars`.

## 5. Fill it in

Open `https://frame.<you>.workers.dev/editor` and log in with your `EDITOR_PASSWORD`. Any user name will do. Under **Content**:

- **Place and language** first: the time zone, the language, and the place for the weather. MET Norway, where the forecast comes from, requires a way to reach whoever asks, so give your email address or website.
- **People**: with a colour, a person gets a row of their own among the calendars. How events find their person is in [integrations.md](integrations.md#people).
- **Calendars**: the address of each one.
- **WiFi**: for the QR code widget, which lets a phone join. Whoever sees the frame, or its picture, can join too, so a guest network is the safest.

**Google Calendar address.** Open Google Calendar → ⚙ Settings → click the calendar under *Settings for my calendars* → *Integrate calendar* → copy **Secret address in iCal format**.

- That address works without making the calendar public. Treat it like a password. The editor doesn't show it again once it is saved, but it is in the file you get with **Export**.
- The *Public address* only works once the calendar is shared publicly with all event details. Otherwise Google returns 404.

The picture under **Frames** then shows what your frame will get. The line at the bottom of it says what is missing or failing.

To look at it from the command line, use a frame's name and your `FRAME_PASSWORD`:

```sh
curl -u frame:PASSWORD https://frame.<you>.workers.dev/status
```

- `/status` should show `"state": "ok"` for weather and calendar. It also shows which layout is drawn for each frame, and whether the agent API is on.
- `https://frame.<you>.workers.dev/preview.png?fresh=1` is the image the frame will get. With several frames, add `&frame=<name>`.
- `pnpm cf tail` streams live logs. You'll see a `refresh` line every 15 minutes and a `frame-wake` line each time a frame fetches.

## 6. Point the frame at it

The frame needs the **offline firmware**. Read [device.md](device.md) first, and back up the certificate partition before flashing.

In the [offline firmware web UI](https://paperlesspaper.github.io/paperlesspaper-firmware-offline/) (Chrome or Edge, over Bluetooth):

| field | value |
|---|---|
| WLAN | your WiFi |
| Download URL | `https://frame.<you>.workers.dev/frame.bmp` (max 128 characters) |
| Settings JSON URL | `https://frame.<you>.workers.dev/settings.json`. Optional: lets you [change the frame later](#changing-the-frames-own-settings) without Bluetooth |
| HTTP user | which frame it is, such as `kitchen` |
| HTTP password | your `FRAME_PASSWORD` |

The first image appears within a minute. After that, the frame wakes at 06:00, 12:00 and 17:00, or at the times you set for it in the editor. Press its button once to update sooner: Bluetooth is on for 30 seconds, then it fetches the image, and a new one is on the wall after about a minute and a half.

### Several frames

All frames have the same addresses and the same password. The editor shows what to enter, on each frame's page under **Frames**. The user name is what tells them apart, so give each its own. A new one shows up in the editor by itself the first time it calls. To arrange it before that, use **Frames → Add a frame**, with the same user name.

Two frames of the same model with the same user name show the same picture. That is also a way to have two alike.

## Changing what a frame shows

Open the editor and arrange it there. No deploy is needed.

Or edit the files in [`layouts/standard/`](../layouts/standard) (the format is in [layout.md](layout.md)), check with `pnpm render`, and run `pnpm deploy`. These are the standard layouts, and what has been saved in their place in the editor goes before the files. An agent with the `API_TOKEN` can do the same as the editor: change layouts with `set_layout`, go back to the file with `remove_layout`, and choose what a frame shows when with `set_schedule`.

## Changing the frame's own settings

Once a frame has the settings JSON URL, it reads `/settings.json` at every wake, just before the image. So these can be changed in the editor, on the frame's page under **Frames**:

- whether the picture turns when the frame is turned
- whether it also updates when it is moved
- a new address

The frame keeps what it has been told. **As it is** says nothing to the frame, so to undo a setting, choose the opposite.

**A new password** is the one thing that is set as a secret. All frames get it, and until you finish, both passwords work.

1. Put `FRAME_NEW_PASSWORD` in `.dev.vars` and upload it with `pnpm cf secret bulk .dev.vars`.
2. Wait until every frame has woken, or press each one's button once and wait a minute. `/status` then shows `"password": "new"` under each frame's `device`.
3. Put the new password in `FRAME_PASSWORD`, remove the `FRAME_NEW_PASSWORD` line and upload.
4. `pnpm cf secret delete FRAME_NEW_PASSWORD`

If the old password has leaked, set the new one over Bluetooth instead: whoever has the old one can read `/settings.json` too.

**A new address.** This works once, and a wrong address can only be corrected over Bluetooth. The frame sends its login to `/settings.json` only while that file is on the same server as the image, so after the move it no longer reads the old one.

1. Get the new address running with the same password, move everything there with **Export and import**, and open its `/preview.png` to check.
2. In the editor on the **old** address, put the new `…/frame.bmp` under **Moving to another address** for each frame.
3. When the new address shows each frame's `device` in `/status`, the old Worker can go.
4. Next time you're at the frame, set the new settings JSON URL over Bluetooth.

## Keeping a copy

**Content → Export and import** in the editor gives you one file with all content, all layouts and all frames with what each shows when. Photos are not in it, nor the passwords for the editor and the frames. The calendars' secret addresses and the WiFi passwords are, so keep the file like a password. Importing it replaces what is there, also on another deployment.

## Updating

```sh
git pull && pnpm install && pnpm check && pnpm deploy
```

If yours is from before 31 December 2026, go by way of the version that moves over what you have set, and open the editor once to see that it is there. The one after it removes what it does not use.

```sh
git fetch && git checkout 236bbe1 && pnpm install && pnpm deploy
git checkout main && git pull && pnpm install && pnpm deploy
```

## Troubleshooting

| symptom | cause |
|---|---|
| `503 FRAME_PASSWORD is not set` | secrets not uploaded yet: `pnpm cf secret bulk .dev.vars`. Or the password is too short |
| `503 EDITOR_PASSWORD is not set` on `/editor` | add it to `.dev.vars` and upload the secrets again. It also has to be 12 characters or more, and not the frame's password |
| `401` on the frame | the HTTP user/password in the frame's settings doesn't match |
| the frame ignores a changed setting | `/status` → `settingsLastRead` under the frame. `null` means the frame has no settings JSON URL, or it is on another server than the image |
| footer "Kalender otillgänglig" | the calendar URL fails. Check it with `curl -I '<url>'`; a 404 means the calendar isn't public, so use the secret address |
| footer "Väder: set …" | the place or the contact is missing: **Content → Place and language** in the editor |
| a frame shows the wrong board | its user name. `/status` lists the frames by name, and the editor shows when each last called |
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
