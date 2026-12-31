import { describe, expect, it } from "vitest";
import { nextTimes } from "../src/repeat";
import { Repeat } from "../src/repeat-schema";
import { weekdayOf } from "../src/time";

const next = (repeat: object, today: string, count = 4) =>
  nextTimes(Repeat.parse(repeat), today, count).map(({ date, n }) => `${date} ${n}`);

describe("what comes back", () => {
  it("knows its weekdays", () => {
    expect(["2026-12-07", "2026-12-09", "2026-12-13"].map(weekdayOf)).toEqual([1, 3, 7]);
  });

  it("comes every so many days, from the first", () => {
    expect(next({ from: "2026-12-30", every: 3, unit: "day" }, "2026-12-01", 3)).toEqual(["2026-12-30 0", "2027-01-02 1", "2027-01-05 2"]);
    expect(next({ from: "2026-12-30", every: 3, unit: "day" }, "2027-01-03", 1)).toEqual(["2027-01-05 2"]);
  });

  it("comes every other week, over a new year with 53 weeks", () => {
    expect(next({ from: "2026-12-10", every: 2, unit: "week" }, "2026-12-11", 3)).toEqual(["2026-12-24 1", "2027-01-07 2", "2027-01-21 3"]);
  });

  it("comes on several weekdays, and counts from the first that there was", () => {
    // From a Wednesday: Monday of that week has not been.
    const repeat = { from: "2026-12-09", unit: "week", days: [5, 1, 3, 3] };
    expect(next(repeat, "2026-12-01", 5)).toEqual(["2026-12-09 0", "2026-12-11 1", "2026-12-14 2", "2026-12-16 3", "2026-12-18 4"]);
    expect(next({ ...repeat, every: 2 }, "2026-12-10", 3)).toEqual(["2026-12-11 1", "2026-12-21 2", "2026-12-23 3"]);
    expect(next({ from: "2026-12-09", unit: "week", days: [1] }, "2026-12-09", 2)).toEqual(["2026-12-14 0", "2026-12-21 1"]);
  });

  it("comes on the last day of a month that is too short", () => {
    expect(next({ from: "2026-12-31", unit: "month" }, "2027-01-01", 3)).toEqual(["2027-01-31 1", "2027-02-28 2", "2027-03-31 3"]);
    expect(next({ from: "2026-12-31", every: 12, unit: "month" }, "2027-01-01", 2)).toEqual(["2027-12-31 1", "2028-12-31 2"]);
  });

  it("refuses what has no meaning", () => {
    for (const wrong of [
      { unit: "day", days: [1] },
      { unit: "week", days: [] },
      { unit: "week", days: [8] },
      { unit: "week", every: 0 },
      { unit: "year" },
    ])
      expect(Repeat.safeParse({ from: "2026-12-09", ...wrong }).success, JSON.stringify(wrong)).toBe(false);
  });
});
