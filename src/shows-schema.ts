import { z } from "zod";
import { english } from "../languages/text";
import type { Way } from "./device/spec";
import { clash, everyDay, MAX_TIMES } from "./shows";

/** What a frame shows, and when, as it is stored and sent (src/shows.ts). */

/** What a layout is kept under. Never changes, whatever it is called. */
export const LayoutId = z.string().regex(/^[a-z0-9-]{1,40}$/, "is not a layout");

const HHMM = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "must be a time like 17:00");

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

/** For one way to stand. */
export const Shows = z
  .object({ always: LayoutId, times: z.array(Time).max(MAX_TIMES).default([]) })
  .strict()
  .superRefine(({ times }, ctx) => {
    const wrong = clash(times);
    if (wrong) ctx.addIssue({ code: "custom", message: english(wrong), path: ["times"] });
  });
export type Shows = z.output<typeof Shows>;

/** For each way to stand that has something of its own. */
export const Plan = z
  .object({ portrait: Shows, "portrait-over": Shows, landscape: Shows, "landscape-over": Shows } satisfies Record<Way, unknown>)
  .partial()
  .strict();
export type Plan = z.output<typeof Plan>;
