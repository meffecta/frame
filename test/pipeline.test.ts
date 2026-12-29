import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { parseConfig } from "../src/config";
import { Code, HEIGHT, WIDTH } from "../src/device/spec";
import { KEYS, refresh, renderDashboard } from "../src/pipeline";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { checkAuth, passwordUsed } from "../src/worker/auth";

const assets = loadNodeAssets();
const config = parseConfig(FIXTURE_CONFIG);

describe("renderDashboard", () => {
  it("renders the fixture world to a frame-sized image using only panel codes", async () => {
    const r = await renderDashboard({ config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets });
    expect(r.codes.length).toBe(WIDTH * HEIGHT);
    const used = new Set(r.codes);
    for (const c of used) expect(Object.values(Code)).toContain(c);
    expect(used.has(Code.black) && used.has(Code.white) && used.has(Code.red)).toBe(true);
    expect(r.bmp.length).toBe(118 + (WIDTH * HEIGHT) / 2);
  });

  it("is deterministic, so the ETag only changes when content does", async () => {
    const a = await renderDashboard({ config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets });
    const b = await renderDashboard({
      config,
      now: new Date(FIXTURE_NOW.getTime() + 60_000),
      store: new MemoryStore(),
      fetch: fixtureFetch,
      assets,
    });
    expect(a.etag).toBe(b.etag);
  });
});

describe("refresh", () => {
  it("stores the frame and only rewrites it when it changed", async () => {
    const store = new MemoryStore();
    const first = await refresh({ config, now: FIXTURE_NOW, store, fetch: fixtureFetch, assets });
    expect(first.changed).toBe(true);
    expect((await store.getBytes(KEYS.frame))?.metadata).toMatchObject({ etag: first.etag });
    const second = await refresh({ config, now: FIXTURE_NOW, store, fetch: fixtureFetch, assets });
    expect(second.changed).toBe(false);
    expect(second.renderedAt).toBe(first.renderedAt);
  });

  it("draws only when something on the board has changed", async () => {
    const state = new MemoryStateStore();
    const ctx = { config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets, state, build: "a" };
    const first = await refresh(ctx);
    expect(first.drawn).toBe(true);

    const same = await refresh({ ...ctx, now: new Date(FIXTURE_NOW.getTime() + 60_000) });
    expect(same).toMatchObject({ drawn: false, changed: false, etag: first.etag });

    await state.apply({ op: "add_note", text: "Köp mjölk" }, "2026-12-09");
    const noted = await refresh(ctx);
    expect(noted).toMatchObject({ drawn: true, changed: true });
    expect((await ctx.store.getBytes(KEYS.frame))?.metadata).toMatchObject({ etag: noted.etag });
  });

  it("draws again for a new version of the code, and when forced", async () => {
    const ctx = { config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets, build: "a" };
    await refresh(ctx);
    expect(await refresh({ ...ctx, build: "b" })).toMatchObject({ drawn: true, changed: false });
    expect(await refresh({ ...ctx, build: "b" })).toMatchObject({ drawn: false });
    expect(await refresh({ ...ctx, build: "b" }, { force: true })).toMatchObject({ drawn: true, changed: false });
  });
});

describe("checkAuth", () => {
  const req = (auth?: string) => new Request("https://x/frame.bmp", { headers: auth ? { Authorization: auth } : {} });
  const withAuth = parseConfig({ FRAME_USER: "frame", FRAME_PASSWORD: "s3cret" });

  it("refuses to serve anything when no password is configured", () => {
    expect(checkAuth(req(), parseConfig({}))?.status).toBe(503);
  });
  it("challenges missing or wrong credentials", () => {
    expect(checkAuth(req(), withAuth)?.status).toBe(401);
    expect(checkAuth(req(`Basic ${btoa("frame:nope")}`), withAuth)?.status).toBe(401);
  });
  it("accepts the right credentials", () => {
    expect(checkAuth(req(`Basic ${btoa("frame:s3cret")}`), withAuth)).toBeUndefined();
  });

  it("accepts the old and the new password while the frame is changing over, and tells them apart", () => {
    const both = parseConfig({ FRAME_USER: "frame", FRAME_PASSWORD: "s3cret", FRAME_NEW_PASSWORD: "n3w" });
    const old = req(`Basic ${btoa("frame:s3cret")}`);
    const changed = req(`Basic ${btoa("frame:n3w")}`);
    expect(checkAuth(old, both)).toBeUndefined();
    expect(checkAuth(changed, both)).toBeUndefined();
    expect(passwordUsed(old, both)).toBe("current");
    expect(passwordUsed(changed, both)).toBe("new");
    expect(checkAuth(req(`Basic ${btoa("other:n3w")}`), both)?.status).toBe(401);
    expect(checkAuth(changed, withAuth)?.status).toBe(401);
  });

  it("stays shut when only the new password is set", () => {
    const onlyNew = parseConfig({ FRAME_NEW_PASSWORD: "n3w" });
    expect(checkAuth(req(`Basic ${btoa("frame:n3w")}`), onlyNew)?.status).toBe(503);
  });
});
