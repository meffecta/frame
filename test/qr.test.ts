import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, FIXTURE_SETTINGS, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { photoBytes, saveBackground, savePhoto } from "../src/backgrounds";
import { Code } from "../src/device/spec";
import { renderDashboard } from "../src/pipeline";
import { joinText, qrCode } from "../src/qr";
import { MemoryStateStore, whole } from "../src/state/state";
import { MemoryStore } from "../src/store";

const hash = (dark: Uint8Array) => createHash("sha256").update(dark).digest("hex").slice(0, 16);

describe("a QR code", () => {
  // The same drawings have been read back, letter for letter, by the two QR readers in macOS.
  it.each([
    ["a", 21, "20c5121183b26a4b"],
    ["https://frame.meffecta.com", 25, "3288557b18582bf1"],
    ["WIFI:T:WPA;S:Gäster;P:fixture-password;;", 29, "fe5c335ec3cfa148"],
    [`https://www.example.com/${"a".repeat(270)}`, 69, "dd52ea94a2b905b6"],
    ["x".repeat(666), 97, "8916b477db5c6d48"],
  ])("is drawn as it has been read: %.40s", (text, size, expected) => {
    const code = qrCode(text);
    expect([code.size, hash(code.dark)]).toEqual([size, expected]);
  });

  it("says when a text is too long", () => {
    expect(() => qrCode("x".repeat(667))).toThrow("too long");
  });

  it("joins a network, also one with signs that mean something in the code", () => {
    expect(joinText({ name: "Guests", password: "long enough" })).toBe("WIFI:T:WPA;S:Guests;P:long enough;;");
    expect(joinText({ name: 'A;B:"C"', password: "a\\b,c;d:e" })).toBe('WIFI:T:WPA;S:A\\;B\\:\\"C\\";P:a\\\\b\\,c\\;d\\:e;;');
    expect(joinText({ name: "Open" })).toBe("WIFI:T:nopass;S:Open;;");
  });
});

describe("the QR code widget", () => {
  const assets = loadNodeAssets();
  const board = { frame: "L", orientation: "portrait" } as const;
  const draw = async (
    qr: object,
    { networks, layout, store = new MemoryStore() }: { networks?: []; layout?: object; store?: MemoryStore } = {},
  ) => {
    const config = fixtureConfig(networks ? { networks } : {});
    const ctx = { config, now: FIXTURE_NOW, store, fetch: fixtureFetch, assets, state: new MemoryStateStore() };
    const rows = [
      { height: 300, widgets: [{ type: "qr", ...qr }] },
      { height: "fill", widgets: [{ type: "space" }] },
    ];
    const r = await renderDashboard(ctx, { layout: { margin: 60, gap: 40, rows, ...layout } });
    expect(r.layoutProblems).toEqual([]);
    return r.codes;
  };
  /** Whether the code is somewhere on the board, module by module, with nothing dark or coloured around it. */
  const has = (codes: Uint8Array, text: string): boolean => {
    const { size, dark } = qrCode(text);
    const at = (x: number, y: number) => codes[y * 1200 + x];
    const first = codes.indexOf(Code.black);
    const [left, top] = [first % 1200, Math.floor(first / 1200)];
    let ring = 0;
    while (at(left + ring, top) === Code.black) ring++;
    const m = ring / 7;
    for (let y = -2; y < size + 2; y++) {
      for (let x = -2; x < size + 2; x++) {
        const inside = x >= 0 && y >= 0 && x < size && y < size;
        // Under it there can be a label.
        if (!inside && y >= size) continue;
        const wanted = inside && dark[y * size + x] ? Code.black : Code.white;
        if (at(left + x * m + (m >> 1), top + y * m + (m >> 1)) !== wanted) return false;
      }
    }
    return true;
  };
  const JOIN = "WIFI:T:WPA;S:Gäster;P:fixture-password;;";

  it.each<[string, object, string]>([
    ["joins the first network", {}, JOIN],
    ["joins the network that is chosen", { network: "w1", labelPlace: "none" }, JOIN],
    ["opens an address, with https:// in front", { address: "example.com/a?b=c" }, "https://example.com/a?b=c"],
    ["opens an address with spaces in and around it", { address: " example.com/my page " }, "https://example.com/my%20page"],
    ["joins the network when the address is only a space", { address: " " }, JOIN],
    ["leaves an address that is whole as it is", { address: "tel:+4612345", labelPlace: "none" }, "tel:+4612345"],
  ])("%s", async (_, options, text) => {
    expect(has(await draw(options), text)).toBe(true);
  });

  it("opens the longest address there can be, in a box that is high enough", async () => {
    const address = `https://${"买".repeat(192)}`;
    const rows = [{ height: 420, widgets: [{ type: "qr", address, labelPlace: "none" }] }];
    expect(has(await draw({}, { layout: { rows } }), address)).toBe(true);
    expect(has(await draw({ address }), address)).toBe(false);
  });

  it("has its label beside it, under it or not at all", async () => {
    const drawn = async (o: object) => {
      const codes = await draw({ label: "Join us", ...o });
      const dark = [...codes.entries()].filter(([, c]) => c === Code.black).map(([i]) => i);
      return { right: Math.max(...dark.map((i) => i % 1200)), bottom: Math.floor(dark.at(-1)! / 1200) };
    };
    const [beside, under, none] = await Promise.all(["beside", "under", "none"].map((labelPlace) => drawn({ labelPlace })));
    expect(beside.right).toBeGreaterThan(none.right + 24);
    expect(beside.bottom).toBe(none.bottom);
    expect(under.right).toBeLessThan(none.right);
    expect(under.bottom).toBeGreaterThan(300);
  });

  it("is on solid paper with an empty edge on a photo, even when the boxes are not to be seen", async () => {
    for (const boxes of [0, 50, 100]) {
      const store = new MemoryStore();
      const pixels = new Uint8Array(photoBytes(board)).fill((Code.green << 4) | Code.green);
      const edit = { zoom: 1, x: 0.5, y: 0.5, fade: 0, contrast: 1, colour: 1 };
      const photo = await savePhoto(store, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
      const background = await saveBackground(store, { pixels, photo, edit, board });
      const codes = await draw({}, { store, layout: { background, boxes } });
      expect(codes.includes(Code.green)).toBe(true);
      expect(has(codes, JOIN)).toBe(true);
    }
  });

  it("says what is missing when there is no network and no address", async () => {
    const codes = await draw({}, { networks: [] });
    expect(codes.includes(Code.black)).toBe(true);
    expect(has(codes, JOIN)).toBe(false);
  });
});

it("a deployment from before there were networks has none", () => {
  const { networks: _, ...settings } = FIXTURE_SETTINGS;
  const state = whole({ rev: 3, settings: settings as typeof FIXTURE_SETTINGS });
  expect(state).toMatchObject({ rev: 3, settings: { ...settings, networks: [] }, notes: [] });
});
