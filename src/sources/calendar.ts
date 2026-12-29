import ICAL from "ical.js";
import type { CalendarConfig } from "../config";
import type { ColorName } from "../device/spec";
import { defineSource } from "../kit/source";
import { addDays, localParts, startOfLocalDay, zonedTimeToUtc } from "../time";

/**
 * Calendars from iCalendar (.ics) feeds. Works with Google Calendar's
 * "Secret address in iCal format" (no need to make the calendar public) or a
 * public calendar's iCal URL. Recurrences (RRULE/RDATE/EXDATE) and moved or
 * cancelled single occurrences (RECURRENCE-ID) are expanded here.
 */

export interface CalendarEvent {
  title: string;
  location?: string;
  calendar: string;
  color: ColorName;
  allDay: boolean;
  /** All-day: local YYYY-MM-DD. Timed: ISO UTC instant. */
  start: string;
  /** All-day: exclusive YYYY-MM-DD. Timed: ISO UTC instant. */
  end: string;
}

export interface CalendarData {
  /** Events overlapping [today, today + calendarDays), sorted by start. */
  events: CalendarEvent[];
  /** Feeds that failed while others succeeded. */
  warnings: string[];
}

export const calendar = defineSource({
  id: "calendar",
  name: { en: "Calendar", sv: "Kalender", nb: "Kalender", de: "Kalender" },
  timeoutMs: 15_000,
  requires: (config) => (config.calendars.length === 0 ? "set CALENDARS" : undefined),
  async load({ config, today, fetch }): Promise<CalendarData> {
    const from = startOfLocalDay(today, config.timezone).getTime();
    const to = startOfLocalDay(addDays(today, config.calendarDays), config.timezone).getTime();

    const results = await Promise.allSettled(
      config.calendars.map(async (cal) => {
        const res = await fetch(cal.url, { headers: { Accept: "text/calendar" } });
        if (!res.ok) throw new Error(`${cal.name}: HTTP ${res.status}`);
        return expandIcs(await res.text(), cal, from, to, config.timezone);
      }),
    );
    const events: CalendarEvent[] = [];
    const warnings: string[] = [];
    for (const r of results) {
      if (r.status === "fulfilled") events.push(...r.value);
      else warnings.push(String((r.reason as Error)?.message ?? r.reason));
    }
    if (warnings.length === results.length) throw new Error(warnings.join("; "));
    events.sort(compareEvents(config.timezone));
    return { events, warnings };
  },
  warnings: (data) => data.warnings,
});

const MAX_OCCURRENCES_SCANNED = 20_000;

/** Expand one .ics feed into concrete events overlapping [fromMs, toMs). */
export function expandIcs(ics: string, cal: CalendarConfig, fromMs: number, toMs: number, tz: string): CalendarEvent[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const vtz of root.getAllSubcomponents("vtimezone")) {
    const tzid = vtz.getFirstPropertyValue("tzid");
    if (typeof tzid === "string" && !ICAL.TimezoneService.has(tzid)) ICAL.TimezoneService.register(vtz);
  }

  const vevents = root.getAllSubcomponents("vevent");
  const masters = new Map<string, ICAL.Component>();
  const exceptions = new Map<string, ICAL.Component[]>();
  for (const ve of vevents) {
    const uid = String(ve.getFirstPropertyValue("uid") ?? "");
    if (ve.hasProperty("recurrence-id")) {
      const list = exceptions.get(uid) ?? [];
      list.push(ve);
      exceptions.set(uid, list);
    } else masters.set(uid, ve);
  }

  const out: CalendarEvent[] = [];
  const emit = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null) => {
    if (String(item.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return;
    const ev = toEvent(item, start, end, cal, tz);
    if (overlaps(ev, fromMs, toMs, tz)) out.push(ev);
  };

  for (const [uid, master] of masters) {
    const event = new ICAL.Event(master, { exceptions: exceptions.get(uid) ?? [] });
    exceptions.delete(uid);
    if (!event.isRecurring()) {
      emit(event, event.startDate, event.endDate);
      continue;
    }
    const it = event.iterator();
    for (let n = 0; n < MAX_OCCURRENCES_SCANNED; n++) {
      const next = it.next();
      if (!next) break;
      const details = event.getOccurrenceDetails(next);
      // An exception can move an occurrence; stop on the series' own time, not the moved one.
      if (instant(next, tz) >= toMs && instant(details.startDate, tz) >= toMs) break;
      emit(details.item, details.startDate, details.endDate);
    }
  }
  // Exceptions whose master is not in the feed: show them as standalone events.
  for (const list of exceptions.values()) {
    for (const ve of list) {
      const e = new ICAL.Event(ve);
      emit(e, e.startDate, e.endDate);
    }
  }
  return out;
}

function toEvent(item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null, cal: CalendarConfig, tz: string): CalendarEvent {
  const base = {
    title: item.summary?.trim() || "(no title)",
    location: item.location?.trim() || undefined,
    calendar: cal.name,
    color: cal.color,
  };
  if (start.isDate) {
    const s = `${start.year}-${pad(start.month)}-${pad(start.day)}`;
    const e = end?.isDate ? `${end.year}-${pad(end.month)}-${pad(end.day)}` : addDays(s, 1);
    return { ...base, allDay: true, start: s, end: e > s ? e : addDays(s, 1) };
  }
  const s = instant(start, tz);
  const e = end ? instant(end, tz) : s;
  return { ...base, allDay: false, start: new Date(s).toISOString(), end: new Date(Math.max(s, e)).toISOString() };
}

/** Epoch ms of an ICAL.Time; floating times are read as wall-clock in `tz`. */
function instant(t: ICAL.Time, tz: string): number {
  if (t.isDate) return zonedTimeToUtc(t.year, t.month, t.day, 0, 0, 0, tz).getTime();
  const zone = t.zone?.tzid;
  if (!zone || zone === "floating") return zonedTimeToUtc(t.year, t.month, t.day, t.hour, t.minute, t.second, tz).getTime();
  return t.toUnixTime() * 1000;
}

function overlaps(ev: CalendarEvent, fromMs: number, toMs: number, tz: string): boolean {
  const s = ev.allDay ? startOfLocalDay(ev.start, tz).getTime() : Date.parse(ev.start);
  const e = ev.allDay ? startOfLocalDay(ev.end, tz).getTime() : Date.parse(ev.end);
  // Zero-length timed events count when they start inside the window.
  return e > s ? s < toMs && e > fromMs : s >= fromMs && s < toMs;
}

function compareEvents(tz: string) {
  const key = (ev: CalendarEvent) => (ev.allDay ? startOfLocalDay(ev.start, tz).getTime() - 1 : Date.parse(ev.start));
  return (a: CalendarEvent, b: CalendarEvent) => key(a) - key(b) || a.title.localeCompare(b.title);
}

// --- agenda ------------------------------------------------------------------

export interface AgendaItem {
  event: CalendarEvent;
  /** Local HH:MM when the event starts on this day; undefined for all-day or continuing events. */
  startTime?: string;
  endTime?: string;
  /** Started on an earlier day. */
  continued: boolean;
}

export interface AgendaDay {
  date: string;
  items: AgendaItem[];
}

/** Group events into local days from `today`, all-day items first. */
export function buildAgenda(events: CalendarEvent[], today: string, days: number, tz: string): AgendaDay[] {
  const out: AgendaDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const dayStart = startOfLocalDay(date, tz).getTime();
    const dayEnd = startOfLocalDay(addDays(date, 1), tz).getTime();
    const items: AgendaItem[] = [];
    for (const ev of events) {
      if (ev.allDay) {
        if (ev.start <= date && ev.end > date) items.push({ event: ev, continued: ev.start < date });
        continue;
      }
      const s = Date.parse(ev.start);
      const e = Date.parse(ev.end);
      const inDay = e > s ? s < dayEnd && e > dayStart : s >= dayStart && s < dayEnd;
      if (!inDay) continue;
      const continued = s < dayStart;
      items.push({
        event: ev,
        continued,
        startTime: continued ? undefined : hhmm(new Date(s), tz),
        endTime: e > s && e <= dayEnd ? hhmm(new Date(e), tz) : undefined,
      });
    }
    items.sort((a, b) => Number(!!a.startTime) - Number(!!b.startTime) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
    out.push({ date, items });
  }
  return out;
}

function hhmm(d: Date, tz: string): string {
  const p = localParts(d, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
