# Architecture

One Cloudflare Worker per frame (per household), on the Free plan. There are no servers to run. The Worker itself only checks credentials; everything below happens in one Durable Object, `FrameObject`.

```
cron */15 ──► refresh()
                 ├─ collect(): every source in parallel, with timeout and last-good fallback
                 ├─ board state      notes, lists, meals, layout
                 ├─ place(layout)    rows and spans → one pixel box per widget
                 ├─ Dashboard(...)   each widget drawn in its box (src/render/widgets/)
                 ├─ satori           JSX → SVG    (flexbox via yoga wasm)
                 ├─ same SVG as last time? stop here, the stored image is right
                 ├─ resvg            SVG → RGBA   (wasm)
                 ├─ quantize         RGBA → panel codes (no dithering)
                 ├─ encodeBmp4       codes → 4-bit top-down BMP
                 └─ store frame:bmp {etag}   (written only when the ETag changes)

frame wakes ──► GET /settings.json (Basic auth)   what it should change about itself, usually 304
            ──► GET /frame.bmp (Basic auth)
                 ├─ store X-OpenPaper-* telemetry
                 ├─ serve stored BMP, ETag, X-OpenPaper-Sleep-Seconds → next WAKE_TIMES slot
                 └─ 304 if If-None-Match matches

agent ──► POST /api/tools/<name>  or  POST /mcp   (bearer token)
                 ├─ validate input (zod), applyOp()
                 └─ refresh(): the stored image is up to date for the frame's next wake
```

## Why it's built this way

- **Pre-render, then serve stored bytes.** The firmware's HTTP timeout is 10 s. Rendering also needs upstream calls, so it runs on the cron trigger. It only happens inline when nothing has been stored yet.
- **Deterministic output.** No "updated at" clock goes on the image, so the ETag only changes when the content does. An unchanged image costs the frame neither a download nor a panel refresh.
- **The scene is drawn for the wake window, not for the minute.** Day or night, and where the sun stands, come from the hours between this wake and the next (`wakeWindow` in `src/device/schedule.ts`). A render 20 minutes before a wake already belongs to that wake. Between wakes the picture stays the same.
- **The layout is data.** `layout.json` is validated by zod definitions in `src/layout/schema.ts`. The same definitions produce `layout.schema.json` and the widget reference in `docs/layout.md` (`pnpm schema`), so the three cannot disagree. Widget heights come from the layout, never from measuring text, which satori cannot do before it lays out.
- **Colour meets colour only on whole pixels.** The quantizer has no in-between colours to give an anti-aliased edge between, say, yellow and blue; it would become a rim of black or white specks. The scene and the charts are SVG drawn with `shape-rendering="crispEdges"` on integer coordinates. Text is anti-aliased against a single background colour, which quantizes cleanly.
- **Everything runs in one Durable Object.** On the Free plan a Worker request or cron run gets 10 ms of CPU, and a render takes more. A Durable Object request gets [30 s on either plan](https://developers.cloudflare.com/durable-objects/platform/limits/). So `src/index.ts` is only the door, and rendering, previews and the agent API are in `src/worker/frame-do.ts`. Don't set `limits.cpu_ms`: the Free plan refuses it.
- **Storage is the Durable Object's own.** Reads see the latest write, so two quick changes from an agent cannot lose one, and the frame never gets an image older than the last refresh. There is nothing else to provision. All logic for agent state is in the pure `applyOp` (`src/state/state.ts`); the object only loads, applies and saves.
- **Pixels are drawn only when the board has changed.** The cron runs 96 times a day and the picture changes far less often. Fetching and laying out takes tens of ms and gives an SVG that says everything about the picture, so its hash (plus the version of the code) decides whether to draw. `/refresh` and `?fresh=1` always draw.
- **Satori's masks are removed before drawing.** It masks every box, on top of a clip path that already clips. Each mask is a separate canvas for resvg: on a laptop the default layout draws in 483 ms with them and 66 ms without, with the same pixels (`dropMasks`, `test/renderer.test.ts`).
- **One tool list, three faces.** `src/agent/tools.ts` defines the tools once. `/api/tools/<name>`, the OpenAPI document and the MCP endpoint are thin wrappers around `callTool`.
- **Wake times are anchored to the wall clock.** `X-OpenPaper-Sleep-Seconds` points at the next local `WAKE_TIMES` slot. Slots closer than 10 min are skipped, because the RTC drifts in deep sleep and the frame may wake slightly early.
- **No dithering.** The layout uses only the six panel colours as flat fills. Anti-aliased edges are snapped to the nearest colour, and greys go to black or white by luma, so text never gets coloured fringes. Dithering only makes sense for photos.
- **Settings are secrets.** Location, calendar URLs and names are personal. `wrangler.jsonc` holds none of them, so the repo can be public. They're uploaded with `wrangler secret bulk .dev.vars`.

## Pinned dependency: satori 0.32.0

From 0.33, satori bundles harfbuzz as wasm and compiles it from bytes at runtime. Cloudflare Workers forbid that, and the build also crashes on `self.location`. 0.32.0 is the last release without it. Upstream fix in progress: vercel/satori#931. Before upgrading, run `pnpm dev` and fetch `/preview.png?fresh=1`. A Node-only test won't catch this.

The wasm path is `satori/yoga.wasm` in 0.32 (`satori/layout.wasm` in later versions).

## Storage keys

In the Durable Object, behind the `Store` interface (`src/store.ts`):

| key | value |
|---|---|
| `frame:bmp` | the current BMP; metadata `{ etag, renderedAt }` |
| `frame:status` | last refresh: what the image was drawn from, per-source state, timings, config problems |
| `device:telemetry` | last `X-OpenPaper-*` headers |
| `device:settings` | when the frame last read `/settings.json` |
| `lastgood:<source>` | last successful result per source (fallback for up to 24 h) |
| `cache:yr:<lat>,<lon>` | met.no response, `Expires` and `Last-Modified` |
| `cache:almanac:<YYYY-MM>` | a month of name days and holidays |
| `cache:electricity:<area>:<date>` | a day of hourly prices |

Next to them, `state` is the board: the JSON document described in [agents.md](agents.md).

## Code map

| path | |
|---|---|
| `layout.json`, `layouts/` | the bundled layout and two alternatives |
| `src/index.ts` | Worker entry: checks credentials, hands over to the Durable Object |
| `src/pipeline.ts` | collect → place → lay out → draw if changed → store |
| `src/layout/` | the layout format (zod schema), row/span placement, bundled default |
| `src/agent/` | tools for agents, the HTTP API and the MCP endpoint |
| `src/state/` | what agents put on the board, and the only function that changes it |
| `src/astro.ts` | sunrise, sunset, sun altitude and moon phase, computed locally |
| `src/config.ts` | env strings → typed `Config` with readable `problems` |
| `src/people.ts` | which family member an event belongs to |
| `src/device/` | panel contract: spec, BMP, PNG preview, quantizer, wake schedule, telemetry, the settings file |
| `src/sources/` | integrations (`Source<T>`) and their registry |
| `src/render/` | page (`dashboard.tsx`), widgets, the scene, board shaping, icons, i18n, satori/resvg renderer |
| `src/worker/` | Workers-only: the Durable Object with routes and refresh (`frame-do.ts`), its storage, auth, wasm and font imports |
| `src/time.ts` | time-zone math (Workers run in UTC) |
| `fixtures/` | offline world: met.no snapshot, two `.ics` feeds, almanac, prices, agent state, fixed clock |
| `scripts/` | `render.ts` (to `out/`), `scenes.ts` (scene contact sheet), `schema.ts` (generated schema and docs) |

`src/worker/` and `src/index.ts` are the only Workers-specific code. Everything else runs in Node too, which is how tests and `pnpm render` work.
