import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { parseAccess } from "../src/access";
import { Code } from "../src/device/spec";
import { keysOf, refresh, renderDashboard } from "../src/pipeline";
import { MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { checkAuth, checkHttps, passwordUsed, userOf } from "../src/worker/auth";

const assets = loadNodeAssets();
const config = fixtureConfig();

describe("renderDashboard", () => {
  it("renders the fixture world to a frame-sized image using only panel codes", async () => {
    const r = await renderDashboard({ config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, assets });
    expect(r.codes.length).toBe(1200 * 1600);
    const used = new Set(r.codes);
    for (const c of used) expect(Object.values(Code)).toContain(c);
    expect(used.has(Code.black) && used.has(Code.white) && used.has(Code.red)).toBe(true);
    expect(r.bmp.length).toBe(118 + (1200 * 1600) / 2);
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
    expect((await store.getBytes(keysOf("frame").image))?.metadata).toMatchObject({ etag: first.etag });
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
    expect((await ctx.store.getBytes(keysOf("frame").image))?.metadata).toMatchObject({ etag: noted.etag });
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
  const withAuth = parseAccess({ FRAME_PASSWORD: "s3cret-enough" });

  it("refuses to serve anything when no password is configured", () => {
    expect(checkAuth(req(), parseAccess({}))?.status).toBe(503);
  });
  it("takes no password shorter than 12 characters", () => {
    const at = (password: string) => {
      const short = parseAccess({ FRAME_PASSWORD: password });
      return [checkAuth(req(`Basic ${btoa(`frame:${password}`)}`), short)?.status, short.problems.length];
    };
    expect(at("elevenchars")).toEqual([503, 1]);
    expect(at("twelve-chars")).toEqual([undefined, 0]);
  });
  it("challenges missing or wrong credentials", () => {
    expect(checkAuth(req(), withAuth)?.status).toBe(401);
    expect(checkAuth(req(`Basic ${btoa("frame:nope")}`), withAuth)?.status).toBe(401);
  });
  it("accepts the right credentials", () => {
    expect(checkAuth(req(`Basic ${btoa("frame:s3cret-enough")}`), withAuth)).toBeUndefined();
  });

  it("takes any user name: it says which frame is calling, and opens nothing by itself", () => {
    expect(checkAuth(req(`Basic ${btoa("kitchen:s3cret-enough")}`), withAuth)).toBeUndefined();
    expect(checkAuth(req(`Basic ${btoa("kitchen:")}`), withAuth)?.status).toBe(401);
    expect(userOf(req(`Basic ${btoa("Kitchen:s3cret-enough")}`))).toBe("Kitchen");
    expect(userOf(req(`Basic ${btoa(String.fromCharCode(...new TextEncoder().encode("Kök:pass")))}`))).toBe("Kök");
    expect(userOf(req())).toBe("");
  });

  it("accepts the old and the new password while the frame is changing over, and tells them apart", () => {
    const both = parseAccess({ FRAME_PASSWORD: "s3cret-enough", FRAME_NEW_PASSWORD: "n3w-and-long" });
    const old = req(`Basic ${btoa("frame:s3cret-enough")}`);
    const changed = req(`Basic ${btoa("frame:n3w-and-long")}`);
    expect(checkAuth(old, both)).toBeUndefined();
    expect(checkAuth(changed, both)).toBeUndefined();
    expect(passwordUsed(old, both)).toBe("current");
    expect(passwordUsed(changed, both)).toBe("new");
    expect(checkAuth(changed, withAuth)?.status).toBe(401);
  });

  describe("the editor", () => {
    const at = (path: string, password: string, env: object = {}) =>
      checkAuth(
        new Request(`https://x${path}`, { headers: { Authorization: `Basic ${btoa(`frame:${password}`)}` } }),
        parseAccess({ FRAME_PASSWORD: "for-the-frame", EDITOR_PASSWORD: "for-the-editor", ...env }),
      )?.status;
    const EDITOR = ["/editor", "/editor/", "/editor/editor.js", "/editor/api/state", "/editor/api/layout", "/editor/api/backgrounds/x"];

    it("opens with its own password, and not with the frame's", () => {
      for (const path of EDITOR) {
        expect(at(path, "for-the-editor"), path).toBeUndefined();
        expect(at(path, "for-the-frame"), path).toBe(401);
        expect(at(path, "the-next-one", { FRAME_NEW_PASSWORD: "the-next-one" }), path).toBe(401);
      }
    });
    it("has a password that is no good for the frame", () => {
      for (const path of ["/frame.bmp", "/settings.json"]) {
        expect(at(path, "for-the-frame"), path).toBeUndefined();
        expect(at(path, "for-the-editor"), path).toBe(401);
      }
      for (const path of ["/preview.png", "/status", "/refresh"]) {
        expect([at(path, "for-the-frame"), at(path, "for-the-editor")], path).toEqual([undefined, undefined]);
      }
    });
    it("is off without a password, and with a short one or the frame's", () => {
      for (const password of ["", "elevenchars", "for-the-frame"]) {
        for (const path of EDITOR) expect(at(path, password, { EDITOR_PASSWORD: password }), path).toBe(503);
        expect(at("/frame.bmp", "for-the-frame", { EDITOR_PASSWORD: password })).toBeUndefined();
      }
      const next = { FRAME_NEW_PASSWORD: "the-next-one", EDITOR_PASSWORD: "the-next-one" };
      expect(at("/editor", "the-next-one", next)).toBe(503);
    });
  });

  it("stays shut when only the new password is set", () => {
    const onlyNew = parseAccess({ FRAME_NEW_PASSWORD: "n3w-and-long" });
    expect(checkAuth(req(`Basic ${btoa("frame:n3w-and-long")}`), onlyNew)?.status).toBe(503);
  });
});

describe("checkHttps", () => {
  const at = (url: string, method = "GET") => checkHttps(new Request(url, { method }));

  it("sends http to https before anyone is asked for a password", () => {
    const r = at("http://frame.example.workers.dev/preview.png?frame=7")!;
    expect([r.status, r.headers.get("Location")]).toEqual([301, "https://frame.example.workers.dev/preview.png?frame=7"]);
    expect(at("http://frame.example.workers.dev/api/tools/add_note", "POST")?.status).toBe(403);
  });
  it("leaves https and the developer's own computer alone", () => {
    for (const url of ["https://frame.example/", "http://localhost:8787/", "http://127.0.0.1:8787/", "http://[::1]:8787/"]) {
      expect(at(url), url).toBeUndefined();
    }
  });
});
