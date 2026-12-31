import { english, type Message } from "../languages/text";
import { parseHHMM, type Wake } from "./device/schedule";
import { boardKey, type FrameModel, orientationOf, type Way } from "./device/spec";
import type { Plan, Shows, Time } from "./shows-schema";
import { msg } from "./told";

/**
 * What a frame shows, and when. For each way it can stand there is one layout
 * for all the time, and any number that take its place at certain times: some
 * hours, some days of the week, or both. The layouts themselves are kept by
 * themselves (src/layout/library.ts), so several frames can show the same one.
 *
 * What has not been set shows something anyway. Turned over, a frame shows the
 * same as the right way up, and the right way up the standard layout.
 *
 * How it is written and checked is in shows-schema.ts. The editor uses this file, and has no need for that one.
 */

/** Each time makes the frame wake twice more on its days. */
export const MAX_TIMES = 8;

export type Hours = Omit<Time, "layout">;

const DAY = 24 * 60;
const WEEK = 7 * DAY;
const ALL = [1, 2, 3, 4, 5, 6, 7];
export const everyDay = (days: number[]): boolean => days.length === 7;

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
export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const sameDays = (a: number[], b: number[]) => a.join() === b.join();
export const WEEKDAYS = [1, 2, 3, 4, 5];
export const WEEKEND = [6, 7];

function daysSaid(days: number[] | undefined): Message | Message[] {
  if (!days || everyDay(days)) return msg("every day");
  if (sameDays(days, WEEKDAYS)) return msg("weekdays");
  if (sameDays(days, WEEKEND)) return msg("weekends");
  return days.map((d) => msg(DAY_NAMES[d - 1]));
}
/** "weekdays 05:00–12:00", for the editor to say in its own language. */
export function timeSaid(time: Hours): Message {
  const days = daysSaid(time.days);
  return { text: wholeDay(time) ? "{days}" : "{days} {from}–{to}", values: { days, from: time.from, to: time.to } };
}
export const timeText = (time: Hours): string => english(timeSaid(time));

/** In the editor an hour can have been cleared. */
const filledIn = ({ from, to }: Hours) => from !== "" && to !== "";

/** What is wrong with a plan that is being made, if anything. */
export function problemIn(plan: Plan): Message | undefined {
  for (const { times } of Object.values(plan)) {
    const wrong = times.every(filledIn) ? clash(times) : msg("Choose both hours of every time");
    if (wrong) return wrong;
  }
  return undefined;
}

/** What is wrong with a set of times, if anything: at any moment there is to be one answer. One that is not filled in yet is left out. */
export function clash(all: Hours[]): Message | undefined {
  const times = all.filter(filledIn);
  for (const [i, a] of times.entries()) {
    if (wholeDay(a) && !a.days) return msg("A layout for every day, all day, belongs under all the time");
    for (const b of times.slice(i + 1)) {
      const meet =
        daysOf(a).some((d) => covers(b, minuteOf(d, parseHHMM(a.from)))) ||
        daysOf(b).some((d) => covers(a, minuteOf(d, parseHHMM(b.from))));
      if (meet) return msg("{a} and {b} overlap", { a: timeSaid(a), b: timeSaid(b) });
    }
  }
  return undefined;
}
