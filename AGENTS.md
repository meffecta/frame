# frame: agent guide

A Cloudflare Worker that renders a six-colour board, made for families first, for the OpenPaper L (1200×1600) and OpenPaper 7 (480×800) e-paper frames (offline firmware) and serves it as a 4-bit BMP. What is drawn comes from a layout (the standard ones are in `layouts/standard/`); people set everything at `/editor`, and agents change notes, lists and the layouts through `/api` and `/mcp`. TypeScript, pnpm, Biome, Vitest. Read `README.md` for what it is, `docs/architecture.md` before structural changes, `docs/extending.md` before adding or changing a widget or a source, `docs/layout.md` before touching the layout format, `docs/agents.md` before touching `src/agent/` or `src/state/`, and `docs/device.md` before touching `src/device/`.

## Commands

```sh
pnpm render                 # offline: fixtures + fixed clock → out/preview.png (+ frame.bmp, preview-device.png)
pnpm render --now 2026-12-09T19:30:00Z --battery 4300   # other times (this one is night), low-battery footer
pnpm render --layout layouts/kitchen.json --name kitchen   # another layout → out/kitchen.png
pnpm render --layout layouts/standard/landscape.json   # the frame on its side
pnpm render --layout layouts/standard/7-portrait.json --name small   # the OpenPaper 7 → out/small.png
pnpm render --state none    # nothing from agents: every widget's empty state (default: fixtures/agent.json)
pnpm render --content frame-<date>.json   # real sources, with a file the user has exported in the editor
pnpm schema                 # regenerate layout.schema.json + the widget reference in docs/layout.md
pnpm site                   # write the website's pages (site/) from scripts/site-page.ts and languages/
pnpm site:images            # draw the pictures on them too: run it when a widget, a bundled layout or an example text has changed
pnpm check                  # typecheck (worker + node + editor) + biome + vitest — run before calling anything done
pnpm format                 # biome --write
pnpm editor                 # build the editor page into dist/site (wrangler does it by itself)
pnpm dev                    # wrangler dev on :8787, /__scheduled triggers the cron
pnpm exec wrangler deploy --dry-run --outdir /tmp/x   # bundle check without deploying
```

## Where settings go

- **What opens the system is a secret of the Worker**: `FRAME_PASSWORD`, `EDITOR_PASSWORD`, `API_TOKEN`, `FRAME_NEW_PASSWORD`, and a data source's key (`secrets` in `defineSource`). They are in `.dev.vars.example`. Nothing else is.
- **Everything else is set in the editor** and kept in the Durable Object. *Content* (`src/content.ts`, `src/state/state.ts`) is shared by all frames: people, calendars, occasions, notes, lists, meals, photos, WiFi networks, place, language. *Frames* (`src/frames.ts`) have their own name, wake times and plan. *Layouts* belong to no frame: each has a name and an id that never changes, and any frame of that model can show it (`src/layout/library.ts`). The plan (`src/shows.ts`) says which layout a frame shows when: for each of the four ways it can stand, one for all the time and others by day of the week and hour.
- **Data belongs to no frame and to no widget.** A widget's options are choices: which list, which occasion, whose. An option that picks from the content is marked with `FROM` (`src/kit/options.ts`), and the editor offers what there is.
- **A frame is known by the user name it logs in with.** `frame` in a layout file is another thing: the model it is made for.
- Keep the words neutral: people, content, frames. A frame can hang in an office. Only the widgets under *Family* are about families.

## Languages

The editor and the website are in several languages, and more are to come: [docs/languages.md](docs/languages.md). Nothing anyone reads is written without `t(…)`, in English, and every language gets the words in the same change. The board has its own (`src/render/i18n.ts` and `words` in each widget). Don't name the languages in a text or lay out for how many there are: both change.

## Working on the design

Where things are:

- `layouts/standard/`: the standard board for each frame, upright (`portrait.json`, `7-portrait.json`) and on its side (`landscape.json`, `7-landscape.json`). `layouts/*.json`: examples, offered under "Start from" in the editor (listed in `src/editor/http.ts`). Which widgets, in which rows, at what heights. Format: `src/layout/schema.ts`.
- `src/widgets/`: one file per widget, made with `defineWidget`. `render` gets `{ options, data, rect, ctx, t }`: its options, what its sources loaded, its pixel box, the `RenderContext` (`src/render/context.ts`) and its words.
- `src/kit/ui.tsx`: the shared pieces and the type scale (`T`). Use those sizes; don't add one for a single widget.
- `src/render/dashboard.tsx`: puts every widget in its box. `src/render/ground.ts`: the boxes behind them and the photo.
- `editor/`: the page at `/editor` (Preact, plain CSS). It knows no widget by name; what it shows comes from `EditorState` (`src/editor/http.ts`).

The loop: edit → `pnpm render` → **Read `out/preview.png`** and look at it. Check:

- text that runs off the right edge (satori doesn't clip unless `overflow: hidden`)
- headings that wrap
- empty space

Try other clocks with `--now` (evening, Sunday), the other layouts with `--layout`, and `--state none`. Fixture data is fictional (Alva, Noah, Sam, Maja); real names live only in the user's own deployment.

After changing a widget's options: `pnpm schema`. Tests fail when `layout.schema.json` or the reference in `docs/layout.md` is stale, when a layout file or a docs example stops validating, and when a widget cannot draw its empty state.

Satori rules that bite:

- Every element with more than one child needs `display: "flex"`.
- No `key` props: satori's JSX types reject them, and they aren't needed.
- Supported CSS is a flexbox subset. `boxSizing: "border-box"` matters on padded fixed-size boxes.
- Ellipsis needs `whiteSpace: nowrap`, `overflow: hidden`, `textOverflow: ellipsis` and a constrained width (`width: 0` + `flexGrow: 1`).
- A style value must never be `undefined` (satori crashes on `trim`). Spread conditional styles instead: `...(wide ? { width: 0 } : {})`.
- No `maskImage`: masks are removed before drawing (`dropMasks`), because they are slow. Clip with `overflow: "hidden"`.
- Text cannot be measured before layout. Widgets fit content by line height (`rect.h / LINE_H`) or by estimated character width, and say "+2 till" for what doesn't fit.

Colours: only `Color.*` from `src/device/spec.ts`. Anything else gets snapped to the nearest of black/white/red/yellow/blue/green. Yellow needs black text; everything else takes white. The preview uses approximate panel colours; `preview-device.png` shows pure codes.

**No illustrations.** The owner wants it clean: type, thin lines, small weather icons and empty space. No landscapes, houses or other pictures.

**Our own design.** Screens from other products, paperlesspaper's included, show a taste at most. Never rebuild their composition, headings, icons or type.

Colour carries meaning and is never decoration: a dot says whose, red a Sunday or public holiday, blue and black day and night.

**Where two colours meet, draw on whole pixels.** An anti-aliased edge between two pigments has no panel colour to become and turns into specks. Shapes go in an SVG with `shape-rendering="crispEdges"` and integer coordinates (see `hours.tsx`, `electricity.tsx`). White or black text over one flat colour is fine; coloured text on a coloured field turns to specks. Judge edges from a 1:1 crop of `out/preview-device.png`, not from the scaled preview.

## Invariants (tests cover most; don't break them)

- `/frame.bmp`:
  - 4-bit, top-down (negative height), uncompressed, exactly the size of the panel: 1200×1600 on the L, 800×480 on the 7 (`PANELS` in `src/device/spec.ts`).
  - Nibbles are panel codes 0,1,2,3,5,6 (never 4), high nibble = left pixel.
  - Anything else makes the firmware dither or reject it.
  - The L takes it upright and the 7 lying down. A board that stands the other way is turned by `toPanel` (`src/device/orientation.ts`); the firmware only does half turns.
  - The ETag differs for a frame that has been turned over (`etagFor`), or it would skip drawing and hang upside down.
- `/settings.json` changes the physical frame, and a mistake there can only be undone over Bluetooth:
  - Leave out whatever doesn't validate. Never send `chargerMode` (charging ordinary batteries is dangerous).
  - Both passwords must work while `FRAME_NEW_PASSWORD` is set.
  - A new address (`downloadUrl`) is never exported, so that an old file cannot send a frame somewhere.
  - It can hold a password: `/status`, logs and `problems` (drawn on the image) name settings, never their values.
- Rendering must be deterministic for the same data. The ETag is the BMP hash, and a changed ETag costs the frame a download and a visible refresh. Don't put a clock or "updated at" on the image. Anything that follows the time of day must use `ctx.window` (the wake window), never `ctx.now`'s minute: a test renders a minute apart and expects the same ETag.
- **Layout pixels are not always panel pixels.** The 7 is laid out on 600×1000 and drawn at 0.8. Widgets and layouts count in layout pixels (`sizeOf`); photos, `ground.ts` areas and the BMP in panel pixels (`pixelsOf`). A widget never asks which frame it is on, only how large its box is.
- When a frame wakes is `wakesOf` (`src/frames.ts`), never `wakeTimes` alone: it also wakes when a layout that is only shown at certain times starts and ends.
- Everything stored about a frame has a key of its own (`keysOf` in `src/pipeline.ts`), so one deployment can serve several. Whatever draws or refreshes goes through `framesInUse`.
- What the editor's page uses must not import zod, which is five times as large as the page. So what is worked out and what is checked are in files of their own: `src/shows.ts` and `src/shows-schema.ts`, `src/repeat.ts` and `src/repeat-schema.ts`. `test/editor-bundle.test.ts` fails when it gets in.
- No widget is known by name outside its own file, `src/widgets/index.ts` and the layout files. The schema, the docs, the editor and the tests are derived from the list.
- Every widget draws something sensible with no data (source down, nothing configured, nothing from agents).
- What is stored changes only through `applyOp` (`src/state/state.ts`, pure). Tools validate with zod and never throw for bad input; they return an error the agent can act on.
- `/api` and `/mcp` take only the bearer `API_TOKEN`; the frame's Basic credentials must not open them. Log tool names, never arguments.
- `set_layout` must validate, check the fit and test-render before storing. The editor saves through it too. A stored layout that no longer validates falls back to the standard one for that board.
- The editor saves only the parts that were changed, and says what they were before. If an agent has changed one meanwhile the answer is 409, and nothing is overwritten.
- The frame's password must not open `/editor`, and `EDITOR_PASSWORD` must not open what the frame fetches (`src/worker/auth.ts`): the firmware doesn't verify certificates, so the frame's login can be stolen.
- `/editor` takes a Basic login, and browsers send that along with requests from other sites. So `src/index.ts` refuses anything but `GET` and `HEAD` with a foreign `Origin`.
- Code 4 (`OPEN`) marks where the photo shows, and 7 and 8 (`VEIL`) where it shows through a box. They must be gone (`fillOpen`) before the BMP is made. The editor gets them as transparent pixels and has the photo behind.
- It must run on Cloudflare's Free plan. `src/index.ts` gets 10 ms of CPU there, so it only checks credentials; all work goes in `src/worker/frame-do.ts`. No KV, no `limits` in `wrangler.jsonc`, nothing that needs Workers Paid.
- `refresh()` skips drawing when the SVG and what is behind it are the same as last time. Whatever affects the picture must be in the SVG, in `behind` (`src/pipeline.ts`) or in the code.
- `X-OpenPaper-Sleep-Seconds` must stay within 60–86400. The frame's HTTP timeout is 10 s, so never make `/frame.bmp` wait on upstreams when a stored image exists. The one exception is a frame that is due another layout than the one drawn, because it has been turned or the time has come. It waits 7 s at most.
- Time zones: Workers run in UTC. Every day boundary and every formatted time goes through `src/time.ts` with `config.timezone`. All-day events are date strings, not instants.
- `src/` outside `src/worker/` and `src/index.ts` must stay runtime-neutral (Node + Workers). `editor/` imports from it, so what it uses must run in a browser too. Inject `fetch`, `Store` and wasm assets; don't import them.
- Sources use `ctx.fetch`, never global `fetch`, so fixtures work.

## Privacy and secrets (this repo is meant to be public)

- No personal data in tracked files: names, coordinates, calendar URLs, email or met.no contact. The one exception is the project's contact address, `marcus@meffecta.com`, in the README and the site's footer. Passwords come from `.dev.vars` locally and `wrangler secret bulk .dev.vars` in production; `wrangler.jsonc` has no `vars` on purpose. The rest is in the Durable Object. An exported file (`frame-*.json`) is git-ignored.
- `.env` holds the user's Cloudflare API token for deploys (`pnpm cf …` maps `CLOUDFLARE_API_TOKEN_AGENT`). Don't print it. `.dev.vars` and `.env` are git-ignored; don't read them.
- Calendar URLs are bearer secrets. Never echo them in logs, `/status` or the editor's state (both show only the host), to agents or in error messages. The one way out is `GET /editor/api/export`, which the owner asks for.
- The same goes for the WiFi passwords, except that a `qr` widget draws one as a code: whoever sees the picture of the frame can join.
- Ask before `pnpm deploy`, `pnpm cf secret …` or anything else that changes the Cloudflare account.

## Gotchas

- **Preact 11 does not add `px` to numbers in `style`.** Write strings. (Satori does add it.)
- **Untested on a real frame:** which way a landscape board is turned on the L (`LANDSCAPE_OVER` in `src/device/orientation.ts`), and everything about the OpenPaper 7. Nobody here has one.
- **Node tests don't run the Durable Object.** After touching `src/worker/` or `src/index.ts`, try it in `pnpm dev`.
- **MCP**: `src/agent/mcp.ts` answers both the 2025-11-25 handshake and the stateless 2026-07-28 revision. `test/mcp-client.test.ts` runs the official client library against it in-process (2025-11-25); the stateless revision has unit tests only, and Grok is untried. Don't claim a client works that hasn't been tried; `docs/agents.md` lists what has.
- **satori is pinned to 0.32.0.** Newer versions compile harfbuzz wasm at runtime, which Workers forbid (vercel/satori#931). After any satori/resvg bump, verify in `pnpm dev` with `/preview.png?fresh=1`; Node tests won't catch it. The pinned version has GHSA-wx4j-mvgx-mqwp (unescaped styles and `<svg>` elements), which doesn't reach us as long as text from outside only ever goes in as text: never in a `style`, an attribute or an SVG string.
- Wasm and fonts (Inter, Jost and Bitter, 300–700) are static module imports in `src/worker/assets.ts` (wrangler `rules`), but read from disk in `scripts/node-assets.ts`. Keep the two in sync.
- Calendars are written in by others (invitations, shared calendars). `src/sources/calendar.ts` limits how far ical.js may look for dates and leaves out events it can't read, one at a time. Errors must not hold an address: they are drawn on the wall.
- ical.js registers `VTIMEZONE`s globally per isolate. That's fine for one deployment.
- BSD `sed` has no `\b`. Prefer `perl -pi` or an editor for renames. A missed rename of `escape` once fell through silently to the global `escape()`.
- met.no blocks requests without an identifying User-Agent (the contact under *Place and language*), and its terms require honouring `Expires`. Don't hammer it from tests; use the fixture.

## Adding a widget, a source or an agent tool

- Widget or source: `docs/extending.md`. In short: one file with `defineWidget` in `src/widgets/` and a line in `src/widgets/index.ts`; one file with `defineSource` in `src/sources/`, a fixture, and its key, if it has one, in `.dev.vars.example` and `package.json`. Then `pnpm schema`.
- The code in `docs/extending.md` is quoted from `examples/departures.tsx`; a test compares them.
- Tool: add it to `tools` in `src/agent/tools.ts` (name, description written for an agent, zod input, `run`). It then appears in `/api`, the OpenAPI document and MCP by itself. New state needs an `Op` in `applyOp`, with tests, and a row in `docs/agents.md`.
