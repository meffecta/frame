import type { Person } from "../src/content";
import type { ContentInput, ContentView } from "../src/editor/content";
import { WIFI_PASSWORD } from "../src/qr";
import type { Repeat } from "../src/repeat-schema";
import type { Note } from "../src/state/state";
import { weekdayOf } from "../src/time";
import { t } from "./words";

/**
 * The content as it is being filled in: text in fields, with lines that are
 * not complete yet. Pure, so that what is sent can be tested.
 */
type Colour = NonNullable<Person["color"]>;

export interface Recurring {
  id?: string;
  text: string;
  /** Nobody: it is for everyone. More than one: they take turns, in this order. */
  who: string[];
  every: number;
  unit: Repeat["unit"];
  days: number[];
  from: string;
  until: string;
}

export interface Draft {
  people: { name: string; color?: Colour; birthday: string }[];
  /** `host` for one whose address is stored, `url` for a new address. */
  calendars: { id: string; name: string; color: Colour; host?: string; url?: string }[];
  /** `secured` for one whose password is stored, `password` for a new one. */
  networks: { id: string; name: string; secured?: boolean; password?: string }[];
  calendarDays: number;
  timezone: string;
  locale: string;
  place: { name: string; lat: string; lon: string };
  sources: Record<string, Record<string, string>>;
  countdowns: { id?: string; title: string; date: string }[];
  notes: { id?: string; text: string; person: string; until: string }[];
  /** Notes too, kept apart here: those that come back. */
  recurring: Recurring[];
  /** One item to a line. Without a key: it gets one from its title. */
  lists: { key?: string; title: string; items: string }[];
  meals: Record<string, string>;
}

export function draftOf({ settings, notes, lists, meals, countdowns }: ContentView): Draft {
  const { people, calendars, networks, calendarDays, timezone, locale, place, sources } = settings;
  return {
    people: people.map(({ name, color, birthday }) => ({ name, color, birthday: birthday ?? "" })),
    calendars,
    networks,
    calendarDays,
    timezone: timezone ?? "",
    locale,
    place: { name: place?.name ?? "", lat: place ? String(place.lat) : "", lon: place ? String(place.lon) : "" },
    sources,
    countdowns,
    notes: notes.filter((n) => !n.repeat).map(({ id, text, person, until }) => ({ id, text, person: person ?? "", until: until ?? "" })),
    recurring: notes.flatMap(({ id, text, person, turns, repeat, until }) =>
      repeat
        ? [
            {
              id,
              text,
              who: turns ?? (person ? [person] : []),
              every: repeat.every,
              unit: repeat.unit,
              days: repeat.days ?? [weekdayOf(repeat.from)],
              from: repeat.from,
              until: until ?? "",
            },
          ]
        : [],
    ),
    lists: Object.entries(lists).map(([key, { title, items }]) => ({ key, title: title ?? "", items: items.join("\n") })),
    meals,
  };
}

/** Something is missing, said so that the one who fills it in knows where. */
export class Incomplete extends Error {}

const number = (text: string, message: string) => {
  const n = Number(text.trim().replace(",", "."));
  if (!text.trim() || !Number.isFinite(n)) throw new Incomplete(message);
  return n;
};

/** When it comes back, or undefined while that is not filled in. */
export function repeatOf({ every, unit, days, from }: Recurring): Repeat | undefined {
  if (!from || (unit === "week" && days.length === 0)) return undefined;
  return { from, every, unit, ...(unit === "week" ? { days: [...days].sort() } : {}) };
}

function recurringOf(n: Recurring): Omit<Note, "id"> & { id?: string } {
  const text = n.text.trim();
  if (!n.from) throw new Incomplete(t('"{text}" has no first day', { text }));
  const repeat = repeatOf(n);
  if (!repeat) throw new Incomplete(t('"{text}" has no weekday', { text }));
  return {
    ...(n.id ? { id: n.id } : {}),
    text,
    ...(n.who.length === 1 ? { person: n.who[0] } : {}),
    repeat,
    ...(n.who.length > 1 ? { turns: n.who } : {}),
    ...(n.until ? { until: n.until } : {}),
  };
}

/** Lines with nothing in them are left out. Throws `Incomplete` for one that is half filled in. */
function contentOf(d: Draft): Required<ContentInput> {
  const required = (value: string, message: string) => {
    if (!value.trim()) throw new Incomplete(message);
    return value.trim();
  };
  const { name, lat, lon } = d.place;
  return {
    settings: {
      ...(d.timezone ? { timezone: d.timezone } : {}),
      locale: d.locale,
      ...(lat.trim() || lon.trim()
        ? {
            place: {
              ...(name.trim() ? { name: name.trim() } : {}),
              lat: number(lat, t("The place needs its latitude, a number such as 59.33")),
              lon: number(lon, t("The place needs its longitude, a number such as 18.07")),
            },
          }
        : {}),
      people: d.people
        .filter((p) => p.name.trim() || p.birthday)
        .map((p) => ({
          name: required(p.name, t("One of the people has no name")),
          ...(p.color ? { color: p.color } : {}),
          ...(p.birthday ? { birthday: p.birthday } : {}),
        })),
      calendars: d.calendars
        .filter((c) => c.host || c.name.trim() || c.url?.trim())
        .map(({ id, name, color, host, url }) => ({
          id,
          name: required(name, t("One of the calendars has no name")),
          color,
          ...(url?.trim()
            ? { url: url.trim() }
            : host
              ? {}
              : { url: required("", t('The calendar "{name}" has no address', { name: name.trim() })) }),
        })),
      networks: d.networks
        .filter((n) => n.secured || n.name.trim() || n.password)
        .map(({ id, name, password }) => {
          if (password && !WIFI_PASSWORD.test(password)) {
            throw new Incomplete(t('The password for "{name}" is not 8 to 63 plain letters, digits and signs', { name: name.trim() }));
          }
          return { id, name: required(name, t("One of the WiFi networks has no name")), ...(password === undefined ? {} : { password }) };
        }),
      calendarDays: d.calendarDays,
      sources: Object.fromEntries(
        Object.entries(d.sources).map(([id, values]) => [
          id,
          Object.fromEntries(Object.entries(values).flatMap(([key, v]) => (v.trim() ? [[key, v.trim()]] : []))),
        ]),
      ),
    },
    countdowns: d.countdowns
      .filter((c) => c.title.trim() || c.date)
      .map(({ id, title, date }) => ({
        ...(id ? { id } : {}),
        title: required(title, t("One of the occasions has no name")),
        date: required(date, t('"{title}" has no date', { title: title.trim() })),
      })),
    notes: [
      ...d.notes
        .filter((n) => n.text.trim())
        .map(({ id, text, person, until }) => ({
          ...(id ? { id } : {}),
          text: text.trim(),
          ...(person ? { person } : {}),
          ...(until ? { until } : {}),
        })),
      ...d.recurring.filter((n) => n.text.trim()).map(recurringOf),
    ],
    lists: listsOf(d.lists),
    meals: Object.fromEntries(Object.entries(d.meals).flatMap(([date, text]) => (text.trim() ? [[date, text.trim()]] : []))),
  };
}

function listsOf(lists: Draft["lists"]): Required<ContentInput>["lists"] {
  const out: Required<ContentInput>["lists"] = {};
  const taken = new Set(lists.flatMap((l) => l.key ?? []));
  for (const { key, title, items } of lists) {
    const lines = items
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!key && !title.trim() && lines.length === 0) continue;
    if (!key && !title.trim()) throw new Incomplete(t("One of the lists has no name"));
    out[key ?? keyFor(title, taken)] = { ...(title.trim() ? { title: title.trim() } : {}), items: lines };
  }
  return out;
}

/** What a new list is called by widgets and agents: its title in plain letters. */
function keyFor(title: string, taken: Set<string>): string {
  const plain = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);
  const base = plain || "list";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  taken.add(key);
  return key;
}

const PARTS = ["settings", "notes", "lists", "meals", "countdowns"] as const;

/**
 * What to send: the parts that differ from what was opened, and how those were
 * then, so that nothing an agent wrote in the meantime is lost.
 */
export function changesTo(opened: ContentView, draft: Draft): { content: ContentInput; before: Partial<ContentView> } {
  const now = contentOf(draft);
  const then = contentOf(draftOf(opened));
  const changed = PARTS.filter((part) => JSON.stringify(now[part]) !== JSON.stringify(then[part]));
  return {
    content: Object.fromEntries(changed.map((part) => [part, now[part]])),
    before: Object.fromEntries(changed.map((part) => [part, opened[part]])),
  };
}

export const isChanged = (opened: ContentView, draft: Draft) => JSON.stringify(draftOf(opened)) !== JSON.stringify(draft);

/** The list with one of its entries in another place. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const others = list.filter((_, i) => i !== from);
  return [...others.slice(0, to), list[from], ...others.slice(to)];
}

/** An id for a new calendar or network. It never changes, and says nothing. */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
