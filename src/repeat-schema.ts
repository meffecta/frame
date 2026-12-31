import { z } from "zod";

/** Something that comes back, as it is stored and sent (src/repeat.ts). */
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
