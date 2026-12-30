import type { Config } from "./config";
import type { ColorName } from "./device/spec";
import type { CalendarEvent } from "./sources/calendar";

/**
 * Which of the people an event is about. Rules, in order:
 *  1. A calendar named after a person belongs to that person.
 *  2. Otherwise, people whose names appear in the title as words
 *     ("Alva: gympapåse", "Fotboll Noah", "Alvas kalas").
 *  3. Nobody, or everybody → the shared "everyone" row.
 * A leading "Name:" / "Name, Name2:" / "Name och Name2:" is stripped from the
 * displayed title because the row already says who it is for. A leading "!"
 * marks a timed event as a reminder.
 */

export const EVERYONE = "*";

export interface Lane {
  id: string; // person name, or EVERYONE
  name: string;
  color: ColorName;
}

export interface Assigned {
  lanes: string[];
  title: string;
  reminder: boolean;
}

/** Those who have a row on the board: the ones with a colour. The others are there for their birthdays. */
export const withRow = (people: Config["people"]): { name: string; color: ColorName }[] =>
  people.flatMap(({ name, color }) => (color ? [{ name, color }] : []));

/** Rows to draw: the people (or one per calendar when there are none), then "everyone". */
export function lanesFor(config: Config, everyoneLabel: string): Lane[] {
  const own = withRow(config.people);
  const people = own.length > 0 ? own : config.calendars;
  return [...people.map((p) => ({ id: p.name, name: p.name, color: p.color })), { id: EVERYONE, name: everyoneLabel, color: "black" }];
}

export function assign(event: CalendarEvent, lanes: Lane[]): Assigned {
  const people = lanes.filter((l) => l.id !== EVERYONE);
  let title = event.title.trim();
  let reminder = event.allDay;
  if (title.startsWith("!")) {
    reminder = true;
    title = title.slice(1).trim();
  }

  const byCalendar = people.find((p) => p.name.toLocaleLowerCase() === event.calendar.toLocaleLowerCase());
  let matched: string[] = byCalendar ? [byCalendar.id] : people.filter((p) => nameRegex(p.name).test(title)).map((p) => p.id);
  if (matched.length === people.length && people.length > 1) matched = [];

  const stripped = stripLeadingNames(title, people);
  if (stripped !== title) title = stripped.charAt(0).toLocaleUpperCase() + stripped.slice(1);
  return { lanes: matched.length > 0 ? matched : [EVERYONE], title: title || event.title, reminder };
}

const nameCache = new Map<string, RegExp>();
function nameRegex(name: string): RegExp {
  let re = nameCache.get(name);
  if (!re) {
    // \b is ASCII-only in JS; use Unicode letter lookarounds so "Åsa" and "Alvas" work.
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(name)}s?(?![\\p{L}\\p{N}])`, "iu");
    nameCache.set(name, re);
  }
  return re;
}

function stripLeadingNames(title: string, people: Lane[]): string {
  if (people.length === 0) return title;
  const names = people.map((p) => escapeRegex(p.name)).join("|");
  const prefix = new RegExp(`^(?:(?:${names})s?(?:\\s*(?:,|&|\\+|och|and|og|und)\\s*)?)+\\s*[:\\-–]\\s*`, "iu");
  return title.replace(prefix, "").trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
