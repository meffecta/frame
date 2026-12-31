import { z } from "zod";
import { colour } from "./kit/options";
import { WIFI_PASSWORD } from "./qr";

/**
 * What the frames can show, set in the editor under Content. It belongs to no
 * frame: a widget chooses from it, so the same person, calendar or occasion can
 * be on several frames and is changed in one place. Notes, lists, meals and
 * occasions, which agents change too, are next to it in src/state/state.ts.
 */

const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, "must be one line");

export const Person = z
  .object({
    name: oneLine(30),
    /** Their colour on the board. Without one they have no row of their own among the calendars. */
    color: colour.optional(),
    birthday: z.iso.date().optional(),
  })
  .strict();
export type Person = z.output<typeof Person>;

export const Calendar = z
  .object({
    /** Stays the same when it is renamed, so that the address can be kept without being shown. */
    id: z.string().regex(/^[a-z0-9]{1,32}$/),
    name: oneLine(40),
    color: colour.default("black"),
    /** Whoever has it can read the calendar. It leaves here only in an export, never in the editor's state, to agents or on /status. */
    url: z
      .string()
      .trim()
      .max(2000)
      .transform((s) => s.replace(/^webcal:/i, "https:"))
      .refine((s) => /^https?:\/\//.test(s) && URL.canParse(s), "must be an http(s) address"),
  })
  .strict();
export type Calendar = z.output<typeof Calendar>;

export const Network = z
  .object({
    /** Stays the same when it is renamed, so that the password can be kept without being shown. */
    id: z.string().regex(/^[a-z0-9]{1,32}$/),
    /** What the network calls itself (SSID). */
    name: oneLine(32),
    /** None: the network is open. Like a calendar's address it leaves here only in an export, and in the code on the frame. */
    password: z.string().regex(WIFI_PASSWORD, "must be 8 to 63 plain letters, digits and signs").optional(),
  })
  .strict();
export type Network = z.output<typeof Network>;

const validZone = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
};
const validLocale = (locale: string) => {
  try {
    return Intl.getCanonicalLocales(locale).length === 1;
  } catch {
    return false;
  }
};
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export const Place = z
  .object({
    name: oneLine(40).optional(),
    // met.no wants no more than four decimals.
    lat: z.number().min(-90).max(90).transform(round4),
    lon: z.number().min(-180).max(180).transform(round4),
  })
  .strict();

const names = (list: { name: string }[]) => new Set(list.map((x) => x.name.toLocaleLowerCase())).size === list.length;

export const Settings = z
  .object({
    timezone: z.string().refine(validZone, "is not an IANA time zone, such as Europe/Stockholm").optional(),
    locale: z.string().refine(validLocale, "is not a language tag, such as sv-SE").default("en-GB"),
    place: Place.optional(),
    people: z.array(Person).max(40).refine(names, "two people have the same name").default([]),
    calendars: z
      .array(Calendar)
      .max(20)
      .refine((l) => new Set(l.map((c) => c.id)).size === l.length, "two calendars have the same id")
      .default([]),
    networks: z
      .array(Network)
      .max(10)
      .refine((l) => new Set(l.map((n) => n.id)).size === l.length, "two networks have the same id")
      .default([]),
    calendarDays: z.number().int().min(2).max(31).default(7),
    /** What the data sources have asked for, by the source's id. Checked by the source (src/kit/source.ts). */
    sources: z.record(z.string(), z.record(z.string(), z.string().trim().max(200))).default({}),
  })
  .strict();
export type Settings = z.output<typeof Settings>;

export const emptySettings = (): Settings => Settings.parse({});
