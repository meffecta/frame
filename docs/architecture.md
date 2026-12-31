# Architecture

One Cloudflare Worker for all your frames, on the Free plan. There are no servers to run. The Worker itself only checks credentials; everything below happens in one Durable Object, `FrameObject`.

```
cron */15 ──► refresh()           for each frame that is in use
                 ├─ board state      the content, the layouts, and the frames with what each shows when
                 ├─ layoutAt()       which layout: by the frame, how it stands, the day and the hour (src/shows.ts)
                 ├─ collect()        what its widgets ask for, each thing once, with timeout and last good answer
                 ├─ place(layout)    rows and spans → one pixel box per widget
                 ├─ drawBoard()      each widget drawn in its box (src/widgets/)
                 ├─ satori           JSX → SVG    (flexbox via yoga wasm)
                 ├─ same SVG and photo as last time? stop here, the stored image is right
                 ├─ resvg            SVG → RGBA   (wasm)
                 ├─ quantize         RGBA → panel codes (no dithering)
                 ├─ fillOpen         the photo, already in panel codes, where nothing covers it
                 ├─ toPanel          turned a quarter if the panel takes it the other way
                 ├─ encodeBmp4       codes → 4-bit top-down BMP
                 └─ store frame:<name>:image {etag}   (written only when the ETag changes)

frame wakes ──► GET /settings.json (Basic auth, the user name says which frame)   what it should change about itself, usually 304
            ──► GET /frame.bmp (Basic auth)
                 ├─ store X-OpenPaper-* telemetry, among it how the frame stands
                 ├─ another layout due than the one that was drawn? refresh() while it waits, 7 s at most
                 ├─ serve stored BMP, ETag, X-OpenPaper-Sleep-Seconds → its next wake time
                 └─ 304 if If-None-Match matches

agent ──► POST /api/tools/<name>  or  POST /mcp   (bearer token)
                 ├─ validate input (zod), applyOp()
                 └─ refresh(): the stored image is up to date for the frame's next wake

browser ──► /editor (Basic auth, EDITOR_PASSWORD)
                 ├─ the page itself: static files built from editor/
                 ├─ POST /editor/api/preview       the layout being edited, drawn with recent data
                 ├─ POST /editor/api/photos        a photo, to use on any frame
                 ├─ POST /editor/api/backgrounds   the same, cropped for one board and in panel codes
                 ├─ PUT, DELETE …/layout            change a layout or add one, remove it
                 ├─ PUT  /editor/api/content       the parts of the content that were changed
                 ├─ POST /editor/api/places        where a town is, from Open-Meteo
                 ├─ POST, PUT, DELETE …/frames     add a frame, set it up and say what it shows, remove it
                 └─ GET …/export, POST …/import    all of it as one file
```

## Why it's built this way

- **Pre-render, then serve stored bytes.** The firmware's HTTP timeout is 10 s. Rendering also needs upstream calls, so it runs on the cron trigger. It only happens inline when nothing has been stored yet, or when the frame has been turned. A turn makes do with answers up to an hour old, and gets the stored image if it takes longer than 7 s.
- **Deterministic output.** No "updated at" clock goes on the image, so the ETag only changes when the content does. An unchanged image costs the frame neither a download nor a panel refresh.
- **A widget is one file.** Its definition (`defineWidget`, `src/kit/widget.ts`) holds its options, words, data needs and drawing. The layout's schema, the reference in `docs/layout.md`, the editor's shelf and forms, what is fetched and most tests are worked out from the list in `src/widgets/index.ts`. Nothing else knows any widget by name, the editor included.
- **Widgets ask, sources answer.** A widget says what it needs for its options, and `collect` loads each distinct request once. So a source that is on nobody's board is not called, and needs no switch of its own. A source declares its settings (`defineSource`, `src/kit/source.ts`), so a missing one is found before anything is fetched, and is said the same way on the board, on `/status` and in the editor.
- **One broken widget does not take the board with it.** Satori draws everything in one go and does not say where it failed. So when it does, each widget is tried by itself, and the ones that fail get a message in their box (`drawBoard`).
- **Layouts are shared, and a frame says which it shows when.** A layout has a name and belongs to no frame, so a change to it is on every frame that shows it. A frame has a plan for each way it can stand (`Plan` in `src/shows.ts`): one layout for all the time, and others at certain times, by day of the week and hour. Times must not overlap, so there is never a question of which one wins. Which time it is follows the wake the image is for, and the frame wakes when a time starts and ends. The names can change and the ids cannot, so renaming a layout breaks no plan.
- **A layout is made for one board.** One made for 1200 × 1600 cannot be squeezed into 1600 × 1200, and still less into 480 × 800, so a frame can only be given layouts for its model and how it stands. The four standard ones, from the files in the repo, are always there. What is saved in their place goes before the file until it is removed. The firmware never turns a picture a quarter; `src/device/orientation.ts` does.
- **Widgets don't know which frame they are on.** The OpenPaper 7 is laid out on 600 × 1000 pixels and drawn at 0.8, which makes text about as high in millimetres as on the L. A widget sees a box that is narrower than usual and nothing else, so one written for the L works on both.
- **One deployment serves all frames, and each is known by its user name.** The firmware can send a name and a password and nothing else of ours, and this way all frames have the same addresses and the same password. One that calls for the first time is added by itself, since a frame on a wall cannot be asked. What is stored about a frame has a key of its own, and every refresh draws for the frames that have called in the last 30 days. The others take the data the first has just loaded.
- **Content belongs to no frame.** People, calendars, occasions, lists and photos are kept once, and widgets only say which of them to show. So a birthday is entered in one place and can be on every frame.
- **Photos are dithered in the browser.** Turning a photo into six colours takes more CPU than drawing the board. The editor does it once, and the Worker stores the result as panel codes and copies them in. The preview leaves the photo's pixels transparent, so moving the photo needs no round trip.
- **The layout is data.** It is validated by the widgets' own zod definitions. The same definitions produce `layout.schema.json` and the widget reference (`pnpm schema`), so the three cannot disagree. Widget heights come from the layout, never from measuring text, which satori cannot do before it lays out.
- **Colour meets colour only on whole pixels.** The quantizer has no in-between colours to give an anti-aliased edge between, say, yellow and blue; it would become a rim of black or white specks. Charts and bands are SVG drawn with `shape-rendering="crispEdges"` on integer coordinates. Text is anti-aliased against a single background colour, which quantizes cleanly.
- **Everything runs in one Durable Object.** On the Free plan a Worker request or cron run gets 10 ms of CPU, and a render takes more. A Durable Object request gets [30 s on either plan](https://developers.cloudflare.com/durable-objects/platform/limits/). So `src/index.ts` is only the door, and rendering, previews and the agent API are in `src/worker/frame-do.ts`. Don't set `limits.cpu_ms`: the Free plan refuses it.
- **Storage is the Durable Object's own.** Reads see the latest write, so two quick changes from an agent cannot lose one, and the frame never gets an image older than the last refresh. There is nothing else to provision. All logic for agent state is in the pure `applyOp` (`src/state/state.ts`); the object only loads, applies and saves.
- **Pixels are drawn only when the board has changed.** The cron runs 96 times a day and the picture changes far less often. Fetching and laying out takes tens of ms and gives an SVG that says everything about the picture but the photo, so its hash (with the photo's id and the version of the code) decides whether to draw. `/refresh` and `?fresh=1` always draw.
- **Satori's masks are removed before drawing.** It masks every box, on top of a clip path that already clips. Each mask is a separate canvas for resvg: on a laptop the default layout draws in 483 ms with them and 66 ms without, with the same pixels (`dropMasks`, `test/renderer.test.ts`).
- **One tool list, three faces.** `src/agent/tools.ts` defines the tools once. `/api/tools/<name>`, the OpenAPI document and the MCP endpoint are thin wrappers around `callTool`.
- **Wake times are anchored to the wall clock.** `X-OpenPaper-Sleep-Seconds` points at the frame's next wake time, local time. Slots closer than 10 min are skipped, because the RTC drifts in deep sleep and the frame may wake slightly early.
- **Only photos are dithered.** The widgets use only the six panel colours as flat fills. Anti-aliased edges are snapped to the nearest colour, and greys go to black or white by luma, so text never gets coloured fringes.
- **Only what opens the system is a secret of the Worker.** Passwords and keys are uploaded with `wrangler secret bulk .dev.vars`. Everything else is set in the editor and kept in the Durable Object, so there is one place to look and nothing to deploy. None of it is in the repo, which can be public. The calendars' addresses open the calendars and the WiFi passwords the networks, so the editor gives them back only in an export.

## Pinned dependency: satori 0.32.0

From 0.33, satori bundles harfbuzz as wasm and compiles it from bytes at runtime. Cloudflare Workers forbid that, and the build also crashes on `self.location`. 0.32.0 is the last release without it. Upstream fix in progress: vercel/satori#931. Before upgrading, run `pnpm dev` and fetch `/preview.png?fresh=1`. A Node-only test won't catch this.

The wasm path is `satori/yoga.wasm` in 0.32 (`satori/layout.wasm` in later versions).

## Storage keys

In the Durable Object, behind the `Store` interface (`src/store.ts`):

| key | value |
|---|---|
| `frame:<name>:image` | the frame's current BMP; metadata `{ etag, renderedAt, orientation }` |
| `frame:<name>:status` | last refresh: what the image was drawn from, per-source state, timings, config problems |
| `frame:<name>:telemetry` | last `X-OpenPaper-*` headers |
| `frame:<name>:settings` | when the frame last read `/settings.json` |
| `photo:<id>`, `photo:index` | the photos, and the list of them |
| `background:<id>` | a photo cropped for one kind of board, as panel codes |
| `background:made` | which backgrounds there are: from which photo, how it was cropped and for which board |
| `cache:last:<request>` | last good answer to each request (used for up to 24 h) |
| `cache:<source>:…` | what a source keeps for itself: |
| `cache:weather:<lat>,<lon>` | met.no response, `Expires` and `Last-Modified` |
| `cache:almanac:once:<YYYY-MM>` | a month of name days and holidays |
| `cache:electricity:once:<area>:<date>` | a day of hourly prices |

Next to them, `content` is everything that is set: the content, the layouts, and the frames with what each shows when (`BoardState` in `src/state/state.ts`).

## Code map

| path | |
|---|---|
| `layouts/standard/`, `layouts/` | the standard board for each frame, upright and on its side, and examples to start from |
| `src/kit/` | what widgets and sources are made with: `defineWidget`, `defineSource`, shared pieces and the type scale |
| `src/widgets/` | the widgets, one file each, and the list of them |
| `src/sources/` | the sources, one file each, and `collect.ts`, which loads what is asked for |
| `src/index.ts` | Worker entry: checks credentials, hands over to the Durable Object |
| `src/pipeline.ts` | choose layout → collect → draw if changed → store |
| `src/layout/` | the layout format (zod schema), row/span placement, and all layouts there are: the standard ones and those that have been saved (`library.ts`) |
| `src/agent/` | tools for agents, the HTTP API and the MCP endpoint |
| `src/state/` | everything that is set while it runs, and the only function that changes it |
| `src/content.ts` | what the frames can show: people, calendars, WiFi networks, place, language |
| `src/frames.ts` | the frames: their names, models and settings |
| `src/shows.ts` | which layout a frame shows: by how it stands, the day of the week and the hour |
| `src/qr.ts` | texts as QR codes, and what a phone takes as a network to join |
| `src/repeat.ts` | on which days a recurring note falls |
| `src/*-schema.ts` | how those two are written and checked. Apart, so that the editor's page does not have to carry zod |
| `src/access.ts` | the passwords and the token |
| `src/astro.ts` | sunrise, sunset, sun altitude and moon phase, computed locally |
| `src/config.ts` | content → the `Config` that widgets and sources see, with readable `problems` |
| `src/people.ts` | whom an event belongs to |
| `src/backgrounds.ts` | the stored photos and the backgrounds made from them |
| `src/editor/` | what the editor page talks to |
| `editor/` | the editor page: Preact, built into `dist/site/` by `scripts/build-editor.mjs` |
| `languages/` | the editor's and the website's words in other languages than English: [languages.md](languages.md) |
| `src/told.ts` | what the backend tells a person: a text and its values, which the editor puts into words |
| `site/` | the website, one page for each language. The pages and the boards on them are written by scripts |
| `src/device/` | panel contract: spec, orientation, BMP, PNG preview, quantizer, wake schedule, telemetry, the settings file |
| `src/render/` | page (`dashboard.tsx`), where widgets meet their data (`draw.tsx`), what is behind them (`ground.ts`), board shaping, icons, i18n, satori/resvg renderer |
| `src/worker/` | Workers-only: the Durable Object with routes and refresh (`frame-do.ts`), its storage, what is left there by older versions (`leftovers.ts`), auth, wasm and font imports |
| `src/time.ts` | time-zone math (Workers run in UTC) |
| `fixtures/` | offline world: met.no snapshot, two `.ics` feeds, almanac, prices, agent state, fixed clock |
| `examples/` | the component that `extending.md` explains |
| `scripts/` | `render.ts` (to `out/`), `build-editor.mjs`, `schema.ts` (generated schema and docs), `site.ts` and `site-images.ts` (the website) |

`src/worker/` and `src/index.ts` are the only Workers-specific code, and `editor/` the only code for a browser. Everything else runs in Node too, which is how tests and `pnpm render` work.
