import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG } from "../fixtures/index";
import { moonPhase, sunDay } from "../src/astro";
import { parseConfig } from "../src/config";
import { wakeWindow } from "../src/device/schedule";
import { buildScene, sceneSvg } from "../src/render/scene";

const STOCKHOLM = { lat: 59.3293, lon: 18.0686 };
const near = (d: Date | undefined, iso: string, minutes = 6) => Math.abs((d?.getTime() ?? 0) - Date.parse(iso)) <= minutes * 60_000;

describe("sunDay", () => {
  it("matches the almanac for Stockholm at the winter solstice", () => {
    const s = sunDay(new Date("2026-12-20T23:00:00Z"), new Date("2026-12-21T23:00:00Z"), STOCKHOLM.lat, STOCKHOLM.lon);
    expect(near(s.sunrise, "2026-12-21T07:44:00Z")).toBe(true);
    expect(near(s.sunset, "2026-12-21T13:48:00Z")).toBe(true);
    expect(Math.abs(s.daylightMinutes - 365)).toBeLessThan(10);
  });

  it("and at midsummer", () => {
    const s = sunDay(new Date("2026-06-20T22:00:00Z"), new Date("2026-06-21T22:00:00Z"), STOCKHOLM.lat, STOCKHOLM.lon);
    expect(near(s.sunrise, "2026-06-21T01:31:00Z")).toBe(true);
    expect(near(s.sunset, "2026-06-21T20:08:00Z")).toBe(true);
  });

  it("reports no sunrise in the polar night", () => {
    const s = sunDay(new Date("2026-12-20T23:00:00Z"), new Date("2026-12-21T23:00:00Z"), 69.65, 18.96);
    expect(s.sunrise).toBeUndefined();
    expect(s.daylightMinutes).toBe(0);
  });
});

describe("moonPhase", () => {
  it("is new and full when the moon is", () => {
    const newMoon = moonPhase(new Date("2026-12-09T00:52:00Z"));
    expect(Math.min(newMoon, 1 - newMoon)).toBeLessThan(0.03);
    expect(Math.abs(moonPhase(new Date("2026-12-24T01:28:00Z")) - 0.5)).toBeLessThan(0.03);
  });
});

describe("wakeWindow", () => {
  const tz = "Europe/Stockholm";
  const slots = ["06:00", "12:00", "17:00"];
  const win = (iso: string) => {
    const w = wakeWindow(new Date(iso), slots, tz);
    return [w.start.toISOString(), w.end.toISOString()];
  };

  it("is the wake before now and the one after", () => {
    expect(win("2026-12-09T08:20:00Z")).toEqual(["2026-12-09T05:00:00.000Z", "2026-12-09T11:00:00.000Z"]);
  });

  it("already belongs to a wake that is minutes away", () => {
    expect(win("2026-12-09T10:45:00Z")).toEqual(["2026-12-09T11:00:00.000Z", "2026-12-09T16:00:00.000Z"]);
  });

  it("runs overnight after the last wake of the day", () => {
    expect(win("2026-12-09T19:30:00Z")).toEqual(["2026-12-09T16:00:00.000Z", "2026-12-10T05:00:00.000Z"]);
    expect(win("2026-12-10T01:00:00Z")).toEqual(["2026-12-09T16:00:00.000Z", "2026-12-10T05:00:00.000Z"]);
  });
});

describe("scene", () => {
  const config = parseConfig(FIXTURE_CONFIG);
  const at = (iso: string) => buildScene({ config, window: wakeWindow(new Date(iso), config.wakeTimes, config.timezone) });

  it("is day or night for the whole wake window, not for the minute", () => {
    expect(at("2026-12-09T08:20:00Z")).toMatchObject({ night: false, sun: { progress: expect.any(Number) } });
    expect(at("2026-12-09T19:30:00Z")).toMatchObject({ night: true, moon: expect.any(Number) });
    expect(at("2026-12-09T05:10:00Z")).toEqual(at("2026-12-09T10:30:00Z"));
  });

  it("stays light on a midsummer evening", () => {
    expect(at("2026-06-21T16:00:00Z").night).toBe(false);
  });

  it("draws only whole pixels in panel colours", () => {
    const svg = sceneSvg(
      { night: true, moon: 0.3, clouds: 2, precip: { kind: "sleet", amount: 2 }, thunder: true, fog: true, snow: true, flag: true },
      1200,
      440,
    );
    expect(svg).toContain('shape-rendering="crispEdges"');
    const colours = new Set([...svg.matchAll(/(?:fill|stroke)="(#[0-9a-f]{6})"/g)].map((m) => m[1]));
    for (const c of colours) expect(["#000000", "#0000ff", "#00ff00", "#ff0000", "#ffff00", "#ffffff"]).toContain(c);
    expect(svg).not.toMatch(/\d\.\d/); // no fractional coordinates
  });
});
