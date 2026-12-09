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

export interface WakeWindow {
  /** The wake the stored image is for. */
  start: Date;
  /** The following wake: the image hangs on the wall from start to end. */
  end: Date;
}

/**
 * The period the image being rendered will be on display. Renders from
 * `lookaheadS` before a wake already belong to that wake, because that is the
 * image the frame will pick up. Anything drawn "for now" (sun position, day or
 * night) should use this window instead of the clock, so the image stays the
 * same between wakes.
 */
export function wakeWindow(now: Date, wakeTimes: string[], tz: string, lookaheadS = 20 * 60): WakeWindow {
  const slots = wakeTimes.map(parseHHMM).sort((a, b) => a - b);
  const ref = now.getTime() + lookaheadS * 1000;
  const today = localDateKey(new Date(ref), tz);
  const times: number[] = [];
  for (const dayOffset of [-1, 0, 1, 2]) {
    const [y, m, d] = addDays(today, dayOffset).split("-").map(Number);
    for (const minutes of slots.length > 0 ? slots : [0]) {
      times.push(zonedTimeToUtc(y, m, d, Math.floor(minutes / 60), minutes % 60, 0, tz).getTime());
    }
  }
  const i = times.findLastIndex((t) => t <= ref);
  return { start: new Date(times[i]), end: new Date(times[i + 1]) };
}
