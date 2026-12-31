import { z } from "zod";
import { addDays, dayNumber, weekdayOf } from "./time";

/**
 * Things that come back: the bins every other Thursday, the gym bag on Mondays
 * and Wednesdays. Whole days only, counted from the first one. What has a time
 * of its own belongs in a calendar.
 */
export const Repeat = z
  .object({
    /** The first day it can fall on. Every other week is counted from the week of this day. */
    from: z.iso.date(),
    every: z.number().int().min(1).max(12).default(1),
    unit: z.enum(["day", "week", "month"]),
    /** With "week": which weekdays, 1 is Monday. Without: the weekday of `from`. */
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  })
  .strict()
  .refine((r) => r.unit === "week" || r.days === undefined, "days is only for something that comes back by the week")
  .transform((r) => (r.days ? { ...r, days: [...new Set(r.days)].sort() } : r));
export type Repeat = z.output<typeof Repeat>;

/** Which time it is, counted from 0, if it falls on this day. */
export function occurrence(repeat: Repeat, date: string): number | undefined {
  const { from, every, unit } = repeat;
  if (date < from) return undefined;
  if (unit === "day") {
    const days = dayNumber(date) - dayNumber(from);
    return days % every === 0 ? days / every : undefined;
  }
  if (unit === "week") {
    const on = repeat.days ?? [weekdayOf(from)];
    const at = on.indexOf(weekdayOf(date));
    const weeks = (dayNumber(date) - weekdayOf(date) - (dayNumber(from) - weekdayOf(from))) / 7;
    if (at < 0 || weeks % every !== 0) return undefined;
    // Days of the first week that were over before it began have not been.
    return (weeks / every) * on.length + at - on.filter((d) => d < weekdayOf(from)).length;
  }
  const [y, m, d] = date.split("-").map(Number);
  const [y0, m0, d0] = from.split("-").map(Number);
  const months = (y - y0) * 12 + m - m0;
  // The 31st is the last day of a month that is shorter.
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return months % every === 0 && d === Math.min(d0, last) ? months / every : undefined;
}

/** The next days it falls on, from this day on. */
export function nextTimes(repeat: Repeat, today: string, count: number): { date: string; n: number }[] {
  const out: { date: string; n: number }[] = [];
  let date = today > repeat.from ? today : repeat.from;
  // Every 12 months is the longest there is between two.
  for (let i = 0; i < 366 * count + 1 && out.length < count; i++, date = addDays(date, 1)) {
    const n = occurrence(repeat, date);
    if (n !== undefined) out.push({ date, n });
  }
  return out;
}
