import { addDays, localDateKey, zonedTimeToUtc } from "../time";
import { SLEEP_MAX_S, SLEEP_MIN_S } from "./spec";

/**
 * Seconds until the frame should wake next, for the X-OpenPaper-Sleep-Seconds
 * header. Wakes are anchored to local wall-clock times so the frame refreshes
 * at predictable moments regardless of when it last woke.
 *
 * `toleranceS`: the RTC drifts in deep sleep, so a frame waking a few minutes
 * before a slot would otherwise sleep 60 s and wake again. Slots closer than
 * this are skipped in favour of the following one.
 */
export function sleepSecondsUntilNextWake(now: Date, wakeTimes: string[], tz: string, toleranceS = 10 * 60): number {
  const slots = wakeTimes.map(parseHHMM).sort((a, b) => a - b);
  if (slots.length === 0) return SLEEP_MAX_S;
  const today = localDateKey(now, tz);
  for (const dayOffset of [0, 1, 2]) {
    const [y, m, d] = addDays(today, dayOffset).split("-").map(Number);
    for (const minutes of slots) {
      const t = zonedTimeToUtc(y, m, d, Math.floor(minutes / 60), minutes % 60, 0, tz).getTime();
      const seconds = Math.round((t - now.getTime()) / 1000);
      if (seconds >= toleranceS) return Math.min(SLEEP_MAX_S, Math.max(SLEEP_MIN_S, seconds));
    }
  }
  return SLEEP_MAX_S;
}

export function parseHHMM(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) throw new Error(`invalid time "${s}", expected HH:MM`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error(`invalid time "${s}"`);
  return h * 60 + min;
}
