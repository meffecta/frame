# frame: agent guide

A Cloudflare Worker that renders a 1200×1600 six-colour family board for the OpenPaper L e-paper frame (offline firmware) and serves it as a 4-bit BMP. What is drawn comes from `layout.json`; agents change notes, lists and the layout through `/api` and `/mcp`. TypeScript, pnpm, Biome, Vitest. Read `README.md` for what it is, `docs/architecture.md` before structural changes, `docs/layout.md` before touching the layout format or a widget, `docs/agents.md` before touching `src/agent/` or `src/state/`, and `docs/device.md` before touching `src/device/`.

## Commands

```sh
pnpm render                 # offline: fixtures + fixed clock → out/preview.png (+ frame.bmp, preview-device.png)
pnpm render --now 2026-12-09T19:30:00Z --battery 4300   # other times (this one is night), low-battery footer
pnpm render --layout layouts/kitchen.json --name kitchen   # another layout → out/kitchen.png
pnpm render --state none    # nothing from agents: every widget's empty state (default: fixtures/agent.json)
pnpm render --live          # real sources using .dev.vars (needs the user's settings)
pnpm scenes                 # the weather scene in ten kinds of weather → out/scenes.png
pnpm schema                 # regenerate layout.schema.json + the widget reference in docs/layout.md
pnpm check                  # typecheck (worker + node) + biome + vitest — run before calling anything done
pnpm format                 # biome --write
pnpm dev                    # wrangler dev on :8787, /__scheduled triggers the cron
pnpm exec wrangler deploy --dry-run --outdir /tmp/x   # bundle check without deploying
```

## Working on the design

Where things are:

- `layout.json` (and `layouts/*.json`): which widgets, in which rows, at what heights. Format: `src/layout/schema.ts`.
- `src/render/widgets/`: one component per widget. Each gets `{ opts, rect, ctx }`: its options from the layout, its pixel box, and a `RenderContext` (`src/render/context.ts`) with all data.
- `src/render/widgets/ui.tsx`: the shared pieces and the type scale (`T`). Use those sizes; don't add one for a single widget.
- `src/render/scene.ts`: the weather landscape of `layouts/poster.json`, as an SVG string.
- `src/render/dashboard.tsx`: puts every widget in its box.

The loop: edit → `pnpm render` → **Read `out/preview.png`** and look at it. For the scene, `pnpm scenes` and Read `out/scenes.png`. Check:

- text that runs off the right edge (satori doesn't clip unless `overflow: hidden`)
- headings that wrap
- white text over white shapes in the scene (clouds, fog, snow)
- empty space

Try other clocks with `--now` (evening, Sunday), the other layouts with `--layout`, and `--state none`. Fixture data is fictional (Alva, Noah, Sam, Maja); the user's real family names live only in their `.dev.vars`.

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

Colour carries meaning and is never decoration: a dot says whose, red a Sunday or public holiday, blue and black day and night.

**Where two colours meet, draw on whole pixels.** An anti-aliased edge between two pigments has no panel colour to become and turns into specks. Shapes go in an SVG with `shape-rendering="crispEdges"` and integer coordinates (see `scene.ts`, the charts). White or black text over one flat colour is fine; coloured text on a coloured field turns to specks. Judge edges from a 1:1 crop of `out/preview-device.png`, not from the scaled preview.

## Invariants (tests cover most; don't break them)

- `/frame.bmp`:
  - 4-bit, top-down (negative height), exactly 1200×1600, uncompressed.
  - Nibbles are panel codes 0,1,2,3,5,6 (never 4), high nibble = left pixel.
  - Anything else makes the firmware dither or reject it.
- `/settings.json` changes the physical frame, and a mistake there can only be undone over Bluetooth:
  - Leave out whatever doesn't validate. Never send `chargerMode` (charging ordinary batteries is dangerous).
  - Both passwords must work while `FRAME_NEW_PASSWORD` is set.
  - It can hold a password: `/status`, logs and `problems` (drawn on the image) name settings, never their values.
- Rendering must be deterministic for the same data. The ETag is the BMP hash, and a changed ETag costs the frame a download and a visible refresh. Don't put a clock or "updated at" on the image. Anything that follows the time of day (the scene's sun, day or night) must use `ctx.window` (the wake window), never `ctx.now`'s minute: a test renders a minute apart and expects the same ETag.
- Every widget draws something sensible with no data (source down, nothing configured, nothing from agents).
- Agent state changes only through `applyOp` (`src/state/state.ts`, pure). Tools validate with zod and never throw for bad input; they return an error the agent can act on.
- `/api` and `/mcp` take only the bearer `API_TOKEN`; the frame's Basic credentials must not open them. Log tool names, never arguments.
- `set_layout` must validate, check the fit and test-render before storing. A stored layout that no longer validates falls back to `layout.json`.
- It must run on Cloudflare's Free plan. `src/index.ts` gets 10 ms of CPU there, so it only checks credentials; all work goes in `src/worker/frame-do.ts`. No KV, no `limits` in `wrangler.jsonc`, nothing that needs Workers Paid.
- `refresh()` skips drawing when the SVG is the same as last time. Whatever affects the picture must be in the SVG or in the code.
- `X-OpenPaper-Sleep-Seconds` must stay within 60–86400. The frame's HTTP timeout is 10 s, so never make `/frame.bmp` wait on upstreams when a stored image exists.
- Time zones: Workers run in UTC. Every day boundary and every formatted time goes through `src/time.ts` with `config.timezone`. All-day events are date strings, not instants.
- `src/` outside `src/worker/` and `src/index.ts` must stay runtime-neutral (Node + Workers). Inject `fetch`, `Store` and wasm assets; don't import them.
- Sources use `ctx.fetch`, never global `fetch`, so fixtures work.

## Privacy and secrets (this repo is meant to be public)

- No personal data in tracked files: names, coordinates, calendar URLs, email or met.no contact. Settings come from `.dev.vars` locally and `wrangler secret bulk .dev.vars` in production; `wrangler.jsonc` has no `vars` on purpose.
- `.env` holds the user's Cloudflare API token for deploys (`pnpm cf …` maps `CLOUDFLARE_API_TOKEN_AGENT`). Don't print it. `.dev.vars` and `.env` are git-ignored; don't read them.
- Calendar URLs are bearer secrets. Never echo them in logs, `/status` (it shows only the host) or error messages.
- Ask before `pnpm deploy`, `pnpm cf secret …` or anything else that changes the Cloudflare account.

## Gotchas

- **Node tests don't run the Durable Object.** After touching `src/worker/` or `src/index.ts`, try it in `pnpm dev`.
- **MCP**: `src/agent/mcp.ts` answers both the 2025-11-25 handshake and the stateless 2026-07-28 revision. `test/mcp-client.test.ts` runs the official client library against it in-process (2025-11-25); the stateless revision has unit tests only, and Grok is untried. Don't claim a client works that hasn't been tried; `docs/agents.md` lists what has.
- **satori is pinned to 0.32.0.** Newer versions compile harfbuzz wasm at runtime, which Workers forbid (vercel/satori#931). After any satori/resvg bump, verify in `pnpm dev` with `/preview.png?fresh=1`; Node tests won't catch it.
- Wasm and fonts (Jost and Inter, 300–700) are static module imports in `src/worker/assets.ts` (wrangler `rules`), but read from disk in `scripts/node-assets.ts`. Keep the two in sync.
- ical.js registers `VTIMEZONE`s globally per isolate. That's fine for one household.
- BSD `sed` has no `\b`. Prefer `perl -pi` or an editor for renames. A missed rename of `escape` once fell through silently to the global `escape()`.
- met.no blocks requests without an identifying User-Agent (`MET_USER_AGENT`), and its terms require honouring `Expires`. Don't hammer it from tests; use the fixture.

## Adding an integration

See `docs/integrations.md`. In short: write a `Source<T>` in `src/sources/`, register it in `src/sources/index.ts`, add a fixture, and draw it in a widget.

## Adding a widget or an agent tool

- Widget: options in `src/layout/schema.ts`, component in `src/render/widgets/`, register in `widgets/index.ts`, `pnpm schema`, add it to the "every widget" test. Steps in `docs/layout.md`.
- Tool: add it to `tools` in `src/agent/tools.ts` (name, description written for an agent, zod input, `run`). It then appears in `/api`, the OpenAPI document and MCP by itself. New state needs an `Op` in `applyOp`, with tests, and a row in `docs/agents.md`.
