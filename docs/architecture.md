# Architecture

One Cloudflare Worker per frame (per household). There are no servers to run.

```
cron */15 ──► refresh()
                 ├─ collect(): every source in parallel, with timeout and last-good fallback
                 ├─ Dashboard(...)   JSX layout (src/render/layout.tsx)
                 ├─ satori           JSX → SVG    (flexbox via yoga wasm)
                 ├─ resvg            SVG → RGBA   (wasm)
                 ├─ quantize         RGBA → panel codes (no dithering)
                 ├─ encodeBmp4       codes → 4-bit top-down BMP
                 └─ KV  frame:bmp {etag}   (written only when the ETag changes)

frame wakes ──► GET /frame.bmp (Basic auth)
                 ├─ store X-OpenPaper-* telemetry in KV
                 ├─ serve stored BMP, ETag, X-OpenPaper-Sleep-Seconds → next WAKE_TIMES slot
                 └─ 304 if If-None-Match matches
```

## Why it's built this way

- **Pre-render, then serve stored bytes.** The firmware's HTTP timeout is 10 s. Rendering also needs upstream calls, so it runs on the cron trigger. It only happens inline when nothing has been stored yet.
- **Deterministic output.** No "updated at" clock goes on the image, so the ETag only changes when the content does. An unchanged image costs the frame neither a download nor a panel refresh.
- **Wake times are anchored to the wall clock.** `X-OpenPaper-Sleep-Seconds` points at the next local `WAKE_TIMES` slot. Slots closer than 10 min are skipped, because the RTC drifts in deep sleep and the frame may wake slightly early.
- **No dithering.** The layout uses only the six panel colours as flat fills. Anti-aliased edges are snapped to the nearest colour, and greys go to black or white by luma, so text never gets coloured fringes. Dithering only makes sense for photos.
- **Workers Paid is required.** The Free plan allows 10 ms of CPU per invocation. A render takes a few hundred ms (satori + resvg at 1200×1600). `limits.cpu_ms` is set to 30 s.
- **Settings are secrets.** Location, calendar URLs and names are personal. `wrangler.jsonc` holds none of them, so the repo can be public. They're uploaded with `wrangler secret bulk .dev.vars`.

## Pinned dependency: satori 0.32.0

From 0.33, satori bundles harfbuzz as wasm and compiles it from bytes at runtime. Cloudflare Workers forbid that, and the build also crashes on `self.location`. 0.32.0 is the last release without it. Upstream fix in progress: vercel/satori#931. Before upgrading, run `pnpm dev` and fetch `/preview.png?fresh=1`. A Node-only test won't catch this.

The wasm path is `satori/yoga.wasm` in 0.32 (`satori/layout.wasm` in later versions).

## KV keys

| key | value |
|---|---|
| `frame:bmp` | the current BMP; metadata `{ etag, renderedAt }` |
| `frame:status` | last refresh: per-source state, timings, config problems |
| `device:telemetry` | last `X-OpenPaper-*` headers |
| `lastgood:<source>` | last successful result per source (fallback for up to 24 h) |
| `cache:yr:<lat>,<lon>` | met.no response, `Expires` and `Last-Modified` |

## Code map

| path | |
|---|---|
| `src/index.ts` | Worker entry: routes and cron |
| `src/pipeline.ts` | collect → render → encode → store |
| `src/config.ts` | env strings → typed `Config` with readable `problems` |
| `src/people.ts` | which family member an event belongs to |
| `src/device/` | panel contract: spec, BMP, PNG preview, quantizer, wake schedule, telemetry |
| `src/sources/` | integrations (`Source<T>`) and their registry |
| `src/render/` | layout (JSX), board shaping, icons, i18n, satori/resvg renderer |
| `src/worker/` | Workers-only glue: KV store, auth, wasm and font imports |
| `src/time.ts` | time-zone math (Workers run in UTC) |
| `fixtures/` | offline world: met.no snapshot, two `.ics` feeds, fixed clock |
| `scripts/render.ts` | render locally to `out/` |

`src/worker/` and `src/index.ts` are the only Workers-specific code. Everything else runs in Node too, which is how tests and `pnpm render` work.
