import { describe, expect, it } from "vitest";
import { sunDay } from "../src/astro";
import { wakeWindow } from "../src/device/schedule";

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
