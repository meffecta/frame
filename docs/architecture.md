# Architecture

One Cloudflare Worker per frame (per household), on the Free plan. There are no servers to run. The Worker itself only checks credentials; everything below happens in one Durable Object, `FrameObject`.

```
cron */15 ──► refresh()
                 ├─ board state      notes, lists, meals, layouts
                 ├─ chooseLayout()   the one for this frame and how it stands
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
                 └─ store frame:bmp {etag}   (written only when the ETag changes)

frame wakes ──► GET /settings.json (Basic auth)   what it should change about itself, usually 304
            ──► GET /frame.bmp (Basic auth)
                 ├─ store X-OpenPaper-* telemetry, among it how the frame stands
                 ├─ turned since the image was drawn? refresh() while it waits, 7 s at most
                 ├─ serve stored BMP, ETag, X-OpenPaper-Sleep-Seconds → next WAKE_TIMES slot
                 └─ 304 if If-None-Match matches

agent ──► POST /api/tools/<name>  or  POST /mcp   (bearer token)
                 ├─ validate input (zod), applyOp()
                 └─ refresh(): the stored image is up to date for the frame's next wake

browser ──► /editor (Basic auth, EDITOR_PASSWORD)
                 ├─ the page itself: static files built from editor/
                 ├─ POST /editor/api/preview       the layout being edited, drawn with recent data
                 ├─ POST /editor/api/backgrounds   a photo, already in panel codes
                 └─ PUT  /editor/api/layout        the same set_layout that agents use
```

## Why it's built this way

- **Pre-render, then serve stored bytes.** The firmware's HTTP timeout is 10 s. Rendering also needs upstream calls, so it runs on the cron trigger. It only happens inline when nothing has been stored yet, or when the frame has been turned. A turn makes do with answers up to an hour old, and gets the stored image if it takes longer than 7 s.
- **Deterministic output.** No "updated at" clock goes on the image, so the ETag only changes when the content does. An unchanged image costs the frame neither a download nor a panel refresh.
- **A widget is one file.** Its definition (`defineWidget`, `src/kit/widget.ts`) holds its options, words, data needs and drawing. The layout's schema, the reference in `docs/layout.md`, the editor's shelf and forms, what is fetched and most tests are worked out from the list in `src/widgets/index.ts`. Nothing else knows any widget by name, the editor included.
- **Widgets ask, sources answer.** A widget says what it needs for its options, and `collect` loads each distinct request once. So a source that is on nobody's board is not called, and needs no switch of its own. A source declares its settings (`defineSource`, `src/kit/source.ts`), so a missing one is found before anything is fetched, and is said the same way on the board, on `/status` and in the editor.
- **One broken widget does not take the board with it.** Satori draws everything in one go and does not say where it failed. So when it does, each widget is tried by itself, and the ones that fail get a message in their box (`drawBoard`).
- **A layout for each frame and each way up.** A board made for 1200 × 1600 cannot be squeezed into 1600 × 1200, and still less into 480 × 800. So each frame has two, chosen by what it reports. The firmware never turns a picture a quarter; `src/device/orientation.ts` does.
- **Widgets don't know which frame they are on.** The OpenPaper 7 is laid out on 600 × 1000 pixels and drawn at 0.8, which makes text about as high in millimetres as on the L. A widget sees a box that is narrower than usual and nothing else, so one written for the L works on both.
- **One deployment serves both frames.** What is stored about a frame has a key of its own, and every refresh draws for the frames that have called in the last 30 days. The second takes the data the first has just loaded.
- **Photos are dithered in the browser.** Turning a photo into six colours takes more CPU than drawing the board. The editor does it once, and the Worker stores the result as panel codes and copies them in. The preview leaves the photo's pixels transparent, so moving the photo needs no round trip.
- **The layout is data.** `layout.json` is validated by the widgets' own zod definitions. The same definitions produce `layout.schema.json` and the widget reference (`pnpm schema`), so the three cannot disagree. Widget heights come from the layout, never from measuring text, which satori cannot do before it lays out.
- **Colour meets colour only on whole pixels.** The quantizer has no in-between colours to give an anti-aliased edge between, say, yellow and blue; it would become a rim of black or white specks. Charts and bands are SVG drawn with `shape-rendering="crispEdges"` on integer coordinates. Text is anti-aliased against a single background colour, which quantizes cleanly.
- **Everything runs in one Durable Object.** On the Free plan a Worker request or cron run gets 10 ms of CPU, and a render takes more. A Durable Object request gets [30 s on either plan](https://developers.cloudflare.com/durable-objects/platform/limits/). So `src/index.ts` is only the door, and rendering, previews and the agent API are in `src/worker/frame-do.ts`. Don't set `limits.cpu_ms`: the Free plan refuses it.
- **Storage is the Durable Object's own.** Reads see the latest write, so two quick changes from an agent cannot lose one, and the frame never gets an image older than the last refresh. There is nothing else to provision. All logic for agent state is in the pure `applyOp` (`src/state/state.ts`); the object only loads, applies and saves.
- **Pixels are drawn only when the board has changed.** The cron runs 96 times a day and the picture changes far less often. Fetching and laying out takes tens of ms and gives an SVG that says everything about the picture but the photo, so its hash (with the photo's id and the version of the code) decides whether to draw. `/refresh` and `?fresh=1` always draw.
- **Satori's masks are removed before drawing.** It masks every box, on top of a clip path that already clips. Each mask is a separate canvas for resvg: on a laptop the default layout draws in 483 ms with them and 66 ms without, with the same pixels (`dropMasks`, `test/renderer.test.ts`).
- **One tool list, three faces.** `src/agent/tools.ts` defines the tools once. `/api/tools/<name>`, the OpenAPI document and the MCP endpoint are thin wrappers around `callTool`.
- **Wake times are anchored to the wall clock.** `X-OpenPaper-Sleep-Seconds` points at the next local `WAKE_TIMES` slot. Slots closer than 10 min are skipped, because the RTC drifts in deep sleep and the frame may wake slightly early.
- **Only photos are dithered.** The widgets use only the six panel colours as flat fills. Anti-aliased edges are snapped to the nearest colour, and greys go to black or white by luma, so text never gets coloured fringes.
- **Settings are secrets.** Location, calendar URLs and names are personal. `wrangler.jsonc` holds none of them, so the repo can be public. They're uploaded with `wrangler secret bulk .dev.vars`.

## Pinned dependency: satori 0.32.0

From 0.33, satori bundles harfbuzz as wasm and compiles it from bytes at runtime. Cloudflare Workers forbid that, and the build also crashes on `self.location`. 0.32.0 is the last release without it. Upstream fix in progress: vercel/satori#931. Before upgrading, run `pnpm dev` and fetch `/preview.png?fresh=1`. A Node-only test won't catch this.

The wasm path is `satori/yoga.wasm` in 0.32 (`satori/layout.wasm` in later versions).

## Storage keys

In the Durable Object, behind the `Store` interface (`src/store.ts`):

| key | value |
|---|---|
| `frame:bmp` | the current BMP for the L; metadata `{ etag, renderedAt, orientation }` |
| `frame:status` | last refresh: what the image was drawn from, per-source state, timings, config problems |
| `device:telemetry` | last `X-OpenPaper-*` headers |
| `device:settings` | when the frame last read `/settings.json` |
| `frame:bmp:7`, `frame:status:7`, … | the same four for the OpenPaper 7 |
| `background:<id>`, `background:<id>:source` | a background photo as panel codes, and the photo itself |
| `background:index` | which photos there are, how each was cropped, for which frame and which way up |
| `cache:last:<request>` | last good answer to each request (used for up to 24 h) |
| `cache:<source>:…` | what a source keeps for itself: |
| `cache:weather:<lat>,<lon>` | met.no response, `Expires` and `Last-Modified` |
| `cache:almanac:once:<YYYY-MM>` | a month of name days and holidays |
| `cache:electricity:once:<area>:<date>` | a day of hourly prices |

Next to them, `state` is the board: the JSON document described in [agents.md](agents.md).

## Code map

| path | |
|---|---|
| `layout.json`, `layout-landscape.json`, `layout-7*.json`, `layouts/` | the standard board for each frame and each way it stands, and examples to start from |
| `src/kit/` | what widgets and sources are made with: `defineWidget`, `defineSource`, shared pieces and the type scale |
| `src/widgets/` | the widgets, one file each, and the list of them |
| `src/sources/` | the sources, one file each, and `collect.ts`, which loads what is asked for |
| `src/index.ts` | Worker entry: checks credentials, hands over to the Durable Object |
| `src/pipeline.ts` | choose layout → collect → draw if changed → store |
| `src/layout/` | the layout format (zod schema), row/span placement, bundled default |
| `src/agent/` | tools for agents, the HTTP API and the MCP endpoint |
| `src/state/` | what agents put on the board, and the only function that changes it |
| `src/astro.ts` | sunrise, sunset, sun altitude and moon phase, computed locally |
| `src/config.ts` | env strings → typed `Config` with readable `problems` |
| `src/people.ts` | which family member an event belongs to |
| `src/backgrounds.ts` | the stored background photos |
| `src/editor/` | what the editor page talks to |
| `editor/` | the editor page: Preact, built into `dist/site/` by `scripts/build-editor.mjs` |
| `src/device/` | panel contract: spec, orientation, BMP, PNG preview, quantizer, wake schedule, telemetry, the settings file |
| `src/render/` | page (`dashboard.tsx`), where widgets meet their data (`draw.tsx`), what is behind them (`ground.ts`), board shaping, icons, i18n, satori/resvg renderer |
| `src/worker/` | Workers-only: the Durable Object with routes and refresh (`frame-do.ts`), its storage, auth, wasm and font imports |
| `src/time.ts` | time-zone math (Workers run in UTC) |
| `fixtures/` | offline world: met.no snapshot, two `.ics` feeds, almanac, prices, agent state, fixed clock |
| `examples/` | the component that `extending.md` explains |
| `scripts/` | `render.ts` (to `out/`), `build-editor.mjs`, `schema.ts` (generated schema and docs) |

`src/worker/` and `src/index.ts` are the only Workers-specific code, and `editor/` the only code for a browser. Everything else runs in Node too, which is how tests and `pnpm render` work.
