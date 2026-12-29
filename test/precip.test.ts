import { describe, expect, it } from "vitest";
import { strings } from "../src/render/i18n";
import { precipSummary } from "../src/render/precip";
import type { WeatherPoint } from "../src/sources/weather";

const sv = strings("sv-SE");
const tz = "Europe/Stockholm";
/** 12 hourly points from 09:00 local (08:00Z) with the given mm and symbols. */
const hours = (mm: number[], symbol = "rain"): WeatherPoint[] =>
  mm.map((p, i) => ({ time: new Date(Date.UTC(2026, 11, 9, 8 + i)).toISOString(), temp: 2, precip: p, symbol }));

describe("precipSummary", () => {
  it("says dry when nothing falls", () => {
    expect(precipSummary(hours(Array(12).fill(0)), tz, "sv-SE", sv)).toEqual({ wet: false, text: "Uppehåll närmaste 12 h" });
  });

  it("gives the window and total for later rain", () => {
    const mm = [0, 0, 0, 0, 0, 0, 0.4, 1.2, 0.8, 0, 0, 0]; // 15:00–18:00 local
    expect(precipSummary(hours(mm), tz, "sv-SE", sv)).toEqual({
      wet: true,
      text: "Regn 15–18 · 2,4 mm",
      kind: "Regn",
      detail: "15–18 · 2,4 mm",
      when: "15–18",
      amount: "2,4 mm",
    });
  });

  it("says 'nu' when it is already falling, and names snow and sleet", () => {
    expect(precipSummary(hours([0.3, 0.2, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0], "lightsnow"), tz, "sv-SE", sv).text).toBe("Snö nu–12 · 0,6 mm");
    expect(precipSummary(hours([0.3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "lightsleet"), tz, "sv-SE", sv).text).toBe(
      "Snöblandat regn nu–10 · 0,3 mm",
    );
  });

  it("ignores amounts below 0.1 mm", () => {
    expect(precipSummary(hours([0.05, ...Array(11).fill(0)]), tz, "sv-SE", sv).wet).toBe(false);
  });
});
