import { z } from "zod";
import { parseHHMM, type Wake } from "./device/schedule";
import { boardKey, type FrameModel, orientationOf, type Way } from "./device/spec";

/**
 * What a frame shows, and when. For each way it can stand there is one layout
 * for all the time, and any number that take its place at certain times: some
 * hours, some days of the week, or both. The layouts themselves are kept by
 * themselves (src/layout/library.ts), so several frames can show the same one.
 *
 * What has not been set shows something anyway. Turned over, a frame shows the
 * same as the right way up, and the right way up the standard layout.
 */

/** What a layout is kept under. Never changes, whatever it is called. */
export const LayoutId = z.string().regex(/^[a-z0-9-]{1,40}$/, "is not a layout");

/** Each time makes the frame wake twice more on its days. */
export const MAX_TIMES = 8;

const HHMM = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "must be a time like 17:00");
const everyDay = (days: number[]) => days.length === 7;

/** Some hours on some days. */
export const Time = z
  .object({
    layout: LayoutId,
    /** The days it starts on, 1 is Monday. Omitted: every day. */
    days: z.array(z.number().int().min(1).max(7)).min(1, "choose at least one day").max(7).optional(),
    from: HHMM.default("00:00"),
    /** The first minute it is over. Not later than `from`: on the next day, so the same time is a whole day. */
    to: HHMM.default("00:00"),
  })
  .strict()
  .transform(({ days, ...time }) => {
    const on = [...new Set(days)].sort();
    return { ...time, ...(on.length === 0 || everyDay(on) ? {} : { days: on }) };
  });
export type Time = z.output<typeof Time>;
export type Hours = Omit<Time, "layout">;

/** For one way to stand. */
export const Shows = z
  .object({ always: LayoutId, times: z.array(Time).max(MAX_TIMES).default([]) })
  .strict()
  .superRefine(({ times }, ctx) => {
    const wrong = clash(times);
    if (wrong) ctx.addIssue({ code: "custom", message: wrong, path: ["times"] });
  });
export type Shows = z.output<typeof Shows>;

/** For each way to stand that has something of its own. */
export const Plan = z
  .object({ portrait: Shows, "portrait-over": Shows, landscape: Shows, "landscape-over": Shows } satisfies Record<Way, unknown>)
  .partial()
  .strict();
export type Plan = z.output<typeof Plan>;

const DAY = 24 * 60;
const WEEK = 7 * DAY;
const ALL = [1, 2, 3, 4, 5, 6, 7];

export const wholeDay = ({ from, to }: Pick<Hours, "from" | "to">): boolean => from === to && from === "00:00";
const daysOf = ({ days }: Pick<Hours, "days">): number[] => days ?? ALL;
const lengthOf = ({ from, to }: Pick<Hours, "from" | "to">): number => {
  const minutes = parseHHMM(to) - parseHHMM(from);
  return minutes > 0 ? minutes : minutes + DAY;
};
/** Minutes into the week, from Monday 00:00. */
const minuteOf = (day: number, minutes: number) => (day - 1) * DAY + minutes;
/** How long after the start of `time` on this day the minute is. Counted round the week, so that Sunday night goes on into Monday. */
const since = (time: Hours, day: number, minute: number) => (minute - minuteOf(day, parseHHMM(time.from)) + WEEK) % WEEK;
const covers = (time: Hours, minute: number) => daysOf(time).some((day) => since(time, day, minute) < lengthOf(time));

/** The way whose layouts are shown when this one has none of its own. */
export const sameAs = (way: Way, plan: Plan): Way => (plan[way] ? way : orientationOf(way));

export function showsOf({ model, shows }: { model: FrameModel; shows: Plan }, way: Way): Shows {
  return shows[sameAs(way, shows)] ?? { always: boardKey({ frame: model, orientation: orientationOf(way) }), times: [] };
}

/** The layout for this time of the week. `day` 1 is Monday. */
export const layoutAt = ({ always, times }: Shows, day: number, minutes: number): string =>
  times.find((t) => covers(t, minuteOf(day, minutes)))?.layout ?? always;

/** When there is another layout to show, so that the frame can be awake for it. */
export const changesOf = ({ times }: Shows): Wake[] =>
  times.flatMap(({ days, from, to }) => {
    const over = parseHHMM(to) <= parseHHMM(from);
    return [
      { at: from, ...(days ? { days } : {}) },
      { at: to, ...(days ? { days: over ? days.map((d) => (d % 7) + 1).sort() : days } : {}) },
    ];
  });

/** From 1, Monday. */
export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const sameDays = (a: number[], b: number[]) => a.join() === b.join();
export const WEEKDAYS = [1, 2, 3, 4, 5];
export const WEEKEND = [6, 7];

export function daysText(days: number[] | undefined): string {
  if (!days || everyDay(days)) return "every day";
  if (sameDays(days, WEEKDAYS)) return "weekdays";
  if (sameDays(days, WEEKEND)) return "weekends";
  return days.map((d) => DAY_NAMES[d - 1]).join(", ");
}
/** "weekdays 05:00–12:00" */
export const timeText = (time: Hours): string => (wholeDay(time) ? daysText(time.days) : `${daysText(time.days)} ${time.from}–${time.to}`);

/** What is wrong with a set of times, if anything: at any moment there is to be one answer. */
export function clash(times: Hours[]): string | undefined {
  for (const [i, a] of times.entries()) {
    if (wholeDay(a) && !a.days) return "A layout for every day, all day, belongs under all the time";
    for (const b of times.slice(i + 1)) {
      const meet =
        daysOf(a).some((d) => covers(b, minuteOf(d, parseHHMM(a.from)))) ||
        daysOf(b).some((d) => covers(a, minuteOf(d, parseHHMM(b.from))));
      if (meet) return `${timeText(a)} and ${timeText(b)} overlap`;
    }
  }
  return undefined;
}
