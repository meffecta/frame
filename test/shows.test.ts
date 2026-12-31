import { describe, expect, it } from "vitest";
import { english, type Message } from "../languages/text";
import { sleepSecondsUntilNextWake, wakeWindow } from "../src/device/schedule";
import { newFrame, wakesOf } from "../src/frames";
import { changesOf, clash, layoutAt, problemIn, sameAs, showsOf, timeText } from "../src/shows";
import { Plan, Shows, Time } from "../src/shows-schema";

const [MON, FRI, SAT, SUN] = [1, 5, 6, 7];
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const shows = (...times: object[]) => Shows.parse({ always: "day", times });
const MORNING = { layout: "morning", days: [1, 2, 3, 4, 5], from: "05:00", to: "12:00" };
const said = (m: Message | undefined) => m && english(m);
const WEEKEND = { layout: "weekend", days: [6, 7], from: "05:00", to: "23:00" };

describe("what a frame shows", () => {
  it("is another layout on some days at some hours, and the one for all the time in between", () => {
    const own = shows(MORNING, WEEKEND);
    const at = (day: number, time: string) => layoutAt(own, day, minutes(time));
    expect([at(MON, "04:59"), at(MON, "05:00"), at(FRI, "11:59"), at(FRI, "12:00")]).toEqual(["day", "morning", "morning", "day"]);
    expect([at(SAT, "05:00"), at(SAT, "12:00"), at(SUN, "22:59"), at(SUN, "23:00")]).toEqual(["weekend", "weekend", "weekend", "day"]);
  });

  it("goes on past midnight from the day it started, also from Sunday to Monday", () => {
    const own = shows({ layout: "night", days: [FRI, SUN], from: "22:00", to: "06:00" });
    const at = (day: number, time: string) => layoutAt(own, day, minutes(time));
    expect([at(FRI, "21:59"), at(FRI, "22:00"), at(SAT, "05:59"), at(SAT, "06:00")]).toEqual(["day", "night", "night", "day"]);
    expect([at(SAT, "22:00"), at(SUN, "05:00"), at(SUN, "23:00"), at(MON, "05:59")]).toEqual(["day", "day", "night", "night"]);
  });

  it("can be for whole days", () => {
    const own = shows({ layout: "weekend", days: [SUN, SAT, SAT] });
    expect([FRI, SAT, SUN, MON].map((day) => [layoutAt(own, day, 0), layoutAt(own, day, 1439)])).toEqual([
      ["day", "day"],
      ["weekend", "weekend"],
      ["weekend", "weekend"],
      ["day", "day"],
    ]);
  });

  it("does not have two answers", () => {
    expect(clash([MORNING, WEEKEND, { from: "12:00", to: "05:00", days: [1, 2, 3, 4] }])).toBeUndefined();
    for (const other of [
      { from: "11:59", to: "13:00" },
      { from: "06:00", to: "07:00", days: [3] },
      { from: "22:00", to: "05:01", days: [7] },
      { from: "00:00", to: "00:00", days: [1] },
    ])
      expect(said(clash([MORNING, other])), JSON.stringify(other)).toMatch(/overlap/);
    expect(clash([MORNING, { ...MORNING, days: [6] }])).toBeUndefined();
    expect(Shows.safeParse({ always: "day", times: [MORNING, MORNING] }).error?.issues[0].message).toBe(
      "weekdays 05:00–12:00 and weekdays 05:00–12:00 overlap",
    );
    expect(said(clash([{ from: "00:00", to: "00:00" }]))).toMatch(/all the time/);
    expect(Shows.safeParse({ always: "day", times: Array(9).fill(MORNING) }).success).toBe(false);
  });

  it("refuses what is no time, and forgets days when they are all there", () => {
    for (const bad of [{ days: [] }, { days: [0] }, { days: [8] }, { from: "5:00" }, { to: "24:00" }, { layout: "__proto__" }])
      expect(Time.safeParse({ ...MORNING, ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(Time.parse({ layout: "x", days: [7, 6, 5, 4, 3, 2, 1] })).toEqual({ layout: "x", from: "00:00", to: "00:00" });
    expect(Plan.safeParse({ sideways: { always: "x" } }).success).toBe(false);
  });

  it("is said in words", () => {
    expect([MORNING, WEEKEND, { from: "17:00", to: "22:00" }, { ...MORNING, days: [1, 3] }].map(timeText)).toEqual([
      "weekdays 05:00–12:00",
      "weekends 05:00–23:00",
      "every day 17:00–22:00",
      "Mon, Wed 05:00–12:00",
    ]);
    expect(timeText({ from: "00:00", to: "00:00", days: [6, 7] })).toBe("weekends");
  });

  it("is the same turned over until something is chosen, and else the standard layout", () => {
    const frame = newFrame("L");
    expect(showsOf(frame, "portrait-over")).toEqual({ always: "portrait", times: [] });
    expect(showsOf(newFrame("7"), "landscape-over")).toEqual({ always: "7-landscape", times: [] });
    const plan = Plan.parse({ portrait: shows(MORNING) });
    expect(showsOf({ ...frame, shows: plan }, "portrait-over")).toEqual(plan.portrait);
    const over = { ...plan, "portrait-over": Shows.parse({ always: "other" }) };
    expect(showsOf({ ...frame, shows: over }, "portrait-over").always).toBe("other");
    expect([sameAs("portrait-over", plan), sameAs("portrait-over", over)]).toEqual(["portrait", "portrait-over"]);
  });
});

describe("waking for another layout", () => {
  const frame = { ...newFrame("L"), wakeTimes: ["06:00"], shows: { portrait: shows(MORNING, WEEKEND) } };
  const tz = "Europe/Stockholm";
  const next = (iso: string) => {
    const now = new Date(iso);
    return new Date(now.getTime() + sleepSecondsUntilNextWake(now, wakesOf(frame, "portrait"), tz) * 1000).toISOString();
  };

  it("happens on the days it is for", () => {
    expect(changesOf(shows(MORNING))).toEqual([
      { at: "05:00", days: [1, 2, 3, 4, 5] },
      { at: "12:00", days: [1, 2, 3, 4, 5] },
    ]);
    expect(changesOf(shows({ layout: "x", days: [6, 7] }))).toEqual([
      { at: "00:00", days: [6, 7] },
      { at: "00:00", days: [1, 7] },
    ]);
    // Friday 11 December 2026, in winter time. At noon on the Friday, but not on the Saturday.
    expect(next("2026-12-11T08:00:00Z")).toBe("2026-12-11T11:00:00.000Z");
    expect(next("2026-12-11T12:00:00Z")).toBe("2026-12-12T04:00:00.000Z");
    expect(next("2026-12-12T08:00:00Z")).toBe("2026-12-12T22:00:00.000Z");
    expect(wakesOf(frame, "landscape")).toEqual(["06:00"]);
  });

  it("is what the picture is drawn for", () => {
    const window = wakeWindow(new Date("2026-12-12T10:50:00Z"), wakesOf(frame, "portrait"), tz);
    expect([window.start, window.end].map((d) => d.toISOString())).toEqual(["2026-12-12T05:00:00.000Z", "2026-12-12T22:00:00.000Z"]);
  });
});

describe("a plan that is being made", () => {
  const time = { layout: "evening", from: "18:00", to: "22:00" };
  it("is right when it can be saved, and says what is wrong when it cannot", () => {
    const of = (...times: (typeof time)[]) => ({
      portrait: { always: "portrait", times: [] },
      "landscape-over": { always: "landscape", times },
    });
    expect(problemIn({})).toBeUndefined();
    expect(problemIn(of(time))).toBeUndefined();
    expect(said(problemIn(of({ ...time, to: "" })))).toMatch(/both hours/);
    // The form asks this while an hour is being typed.
    expect(clash([{ from: "18:00", to: "" }, time])).toBeUndefined();
    expect(said(problemIn(of(time, { ...time, from: "21:00", to: "23:00" })))).toMatch(/overlap/);
  });
});
