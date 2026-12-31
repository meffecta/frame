/**
 * Time-zone helpers. Workers run in UTC, so every calendar-day boundary and
 * every formatted time must go through an explicit IANA zone.
 */

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

export function localParts(date: Date, tz: string): LocalParts {
  let f = partsFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short",
    });
    partsFormatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const { type, value } of f.formatToParts(date)) p[type] = value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** Offset of `tz` from UTC at `date`, in minutes (e.g. +60 for CET). */
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = localParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** The UTC instant of a wall-clock time in `tz`. Handles DST by re-checking the offset. */
export function zonedTimeToUtc(y: number, m: number, d: number, hh: number, mm: number, ss: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm, ss);
  let t = guess - tzOffsetMinutes(new Date(guess), tz) * 60_000;
  const off2 = tzOffsetMinutes(new Date(t), tz);
  t = guess - off2 * 60_000;
  return new Date(t);
}

/** YYYY-MM-DD for the local calendar day of `date` in `tz`. */
export function localDateKey(date: Date, tz: string): string {
  const p = localParts(date, tz);
  return dateKey(p.year, p.month, p.day);
}

export function dateKey(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Add whole days to a YYYY-MM-DD key (pure calendar arithmetic, no zones). */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return dateKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Start of the local day `key` in `tz`, as a UTC instant. */
export function startOfLocalDay(key: string, tz: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return zonedTimeToUtc(y, m, d, 0, 0, 0, tz);
}

/** ISO-8601 week number of a YYYY-MM-DD date. */
export function isoWeek(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dow);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);
}

/** Stop waiting after `ms`. What was waited for goes on by itself. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${ms / 1000} s`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Days since 1970 of a YYYY-MM-DD key. */
export const dayNumber = (key: string): number => Date.parse(`${key}T00:00:00Z`) / 86_400_000;
/** 1 is Monday, 7 is Sunday. */
export const weekdayOf = (key: string): number => ((dayNumber(key) + 3) % 7) + 1;
