# frame: agent guide

A Cloudflare Worker that renders a 1200×1600 six-colour family board for the OpenPaper L e-paper frame (offline firmware) and serves it as a 4-bit BMP. TypeScript, pnpm, Biome, Vitest. Read `README.md` for what it is. Read `docs/architecture.md` before structural changes and `docs/device.md` before touching `src/device/`.

## Commands

```sh
pnpm render                 # offline: fixtures + fixed clock → out/preview.png (+ frame.bmp, preview-device.png)
pnpm render --now 2026-12-09T19:30:00Z --battery 4300   # other times, low-battery footer
pnpm render --live          # real sources using .dev.vars (needs the user's settings)
pnpm check                  # typecheck (worker + node) + biome + vitest — run before calling anything done
pnpm format                 # biome --write
pnpm dev                    # wrangler dev on :8787, /__scheduled triggers the cron
pnpm exec wrangler deploy --dry-run --outdir /tmp/x   # bundle check without deploying
```

## Working on the layout

The loop: edit `src/render/layout.tsx` → `pnpm render` → **Read `out/preview.png`** and look at it. Check:

- text that runs off the right edge (satori doesn't clip unless `overflow: hidden`)
- headings that wrap
- sections overlapping their rules
- empty space

Try other clocks with `--now` (evening, Sunday, a day with many events). Fixture data is fictional (Alva, Noah, Sam, Maja); the user's real family names live only in their `.dev.vars`.

Satori rules that bite:

- Every element with more than one child needs `display: "flex"`.
- No `key` props: satori's JSX types reject them, and they aren't needed.
- Supported CSS is a flexbox subset. `boxSizing: "border-box"` matters on padded fixed-size boxes.
- Ellipsis needs `whiteSpace: nowrap`, `overflow: hidden`, `textOverflow: ellipsis` and a constrained width (`width: 0` + `flexGrow: 1`).
- Section heights are fixed constants (`H` in layout.tsx) so the board can be fitted without measuring text. If you change a section, keep the budget (`available`, `allocateRows`) honest.

Colours: only `Color.*` from `src/device/spec.ts`. Anything else gets snapped to the nearest of black/white/red/yellow/blue/green. Yellow needs black text; everything else takes white. The preview uses approximate panel colours; `preview-device.png` shows pure codes.

## Invariants (tests cover most; don't break them)

- `/frame.bmp`:
  - 4-bit, top-down (negative height), exactly 1200×1600, uncompressed.
  - Nibbles are panel codes 0,1,2,3,5,6 (never 4), high nibble = left pixel.
  - Anything else makes the firmware dither or reject it.
- Rendering must be deterministic for the same data. The ETag is the BMP hash, and a changed ETag costs the frame a download and a visible refresh. Don't put a clock or "updated at" on the image.
- `X-OpenPaper-Sleep-Seconds` must stay within 60–86400. The frame's HTTP timeout is 10 s, so never make `/frame.bmp` wait on upstreams when a stored image exists.
- Time zones: Workers run in UTC. Every day boundary and every formatted time goes through `src/time.ts` with `config.timezone`. All-day events are date strings, not instants.
- `src/` outside `src/worker/` and `src/index.ts` must stay runtime-neutral (Node + Workers). Inject `fetch`, `Store` and wasm assets; don't import them.
- Sources use `ctx.fetch`, never global `fetch`, so fixtures work.

## Privacy and secrets (this repo is meant to be public)

- No personal data in tracked files: names, coordinates, calendar URLs, email or met.no contact. Settings come from `.dev.vars` locally and `wrangler secret bulk .dev.vars` in production; `wrangler.jsonc` has no `vars` on purpose.
- `.env` holds the user's Cloudflare API token for deploys (`pnpm cf …` maps `CLOUDFLARE_API_TOKEN_AGENT`). Don't print it. `.dev.vars` and `.env` are git-ignored and their reads are denied in `.claude/settings.json`.
- Calendar URLs are bearer secrets. Never echo them in logs, `/status` (it shows only the host) or error messages.
- Ask before `pnpm deploy`, `pnpm cf secret …` or anything else that changes the Cloudflare account.

## Gotchas

- **satori is pinned to 0.32.0.** Newer versions compile harfbuzz wasm at runtime, which Workers forbid (vercel/satori#931). After any satori/resvg bump, verify in `pnpm dev` with `/preview.png?fresh=1`; Node tests won't catch it.
- Wasm and fonts are static module imports in `src/worker/assets.ts` (wrangler `rules`), but read from disk in `scripts/node-assets.ts`. Keep the two in sync.
- ical.js registers `VTIMEZONE`s globally per isolate. That's fine for one household.
- BSD `sed` has no `\b`. Prefer `perl -pi` or an editor for renames. A missed rename of `escape` once fell through silently to the global `escape()`.
- met.no blocks requests without an identifying User-Agent (`MET_USER_AGENT`), and its terms require honouring `Expires`. Don't hammer it from tests; use the fixture.

## Adding an integration

See `docs/integrations.md`. In short: write a `Source<T>` in `src/sources/`, register it in `src/sources/index.ts`, add a fixture, and draw it in `layout.tsx`.
