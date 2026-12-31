import { z } from "zod";
import { Calendar, Settings } from "../content";
import { Repeat } from "../repeat-schema";
import { LIMITS } from "../state/limits";
import { type BoardState, prune, slug } from "../state/state";
import { msg, Told } from "../told";

/**
 * The content as the editor sees and sends it. It is the same as what is
 * stored, but for the calendars' addresses: those go in, and come out only in an export (backup.ts).
 */

const text = (max: number) => z.string().trim().min(1).max(max);
const Meals = z
  .record(z.iso.date(), text(LIMITS.mealText))
  .refine((m) => Object.keys(m).length <= LIMITS.mealDays, `are at most ${LIMITS.mealDays}`);

/** Who take turns with something that comes back, in this order. */
export const Turns = z.array(z.string().min(1).max(30)).min(2).max(12);
export const turnsFit = (n: { person?: string; repeat?: unknown; turns?: unknown }) => !n.turns || (n.repeat !== undefined && !n.person);
export const TURNS_FIT = "turns is for something that repeats, and takes the place of person";

/** Each part is sent whole, and only if it has been changed. */
export const ContentInput = z
  .object({
    settings: Settings.extend({
      /** Without an address: it keeps the one it has. */
      calendars: z.array(Calendar.extend({ url: Calendar.shape.url.optional() })).max(20),
    }),
    notes: z
      .array(
        z
          .object({
            id: z.string().max(16).optional(),
            text: text(LIMITS.noteText),
            person: z.string().max(30).optional(),
            repeat: Repeat.optional(),
            turns: Turns.optional(),
            until: z.iso.date().optional(),
          })
          .strict()
          .refine(turnsFit, TURNS_FIT),
      )
      .max(LIMITS.notes),
    lists: z.record(
      z.string().regex(/^[a-z0-9-]{1,32}$/),
      z.object({ title: text(LIMITS.title).optional(), items: z.array(text(LIMITS.itemText)).max(LIMITS.listItems) }).strict(),
    ),
    meals: Meals,
    countdowns: z
      .array(z.object({ id: z.string().max(40).optional(), title: text(LIMITS.title), date: z.iso.date() }).strict())
      .max(LIMITS.countdowns),
  })
  .partial()
  .strict();
export type ContentInput = z.output<typeof ContentInput>;

export interface CalendarView {
  id: string;
  name: string;
  color: Calendar["color"];
  /** Where it is, so that two can be told apart. Not the address: that is a key to it. */
  host: string;
}
export interface ContentView extends Pick<BoardState, "notes" | "lists" | "meals" | "countdowns"> {
  settings: Omit<Settings, "calendars"> & { calendars: CalendarView[] };
}

export function contentView(state: BoardState, today: string): ContentView {
  const { settings, notes, lists, meals, countdowns } = prune(state, today);
  return {
    settings: {
      ...settings,
      calendars: settings.calendars.map(({ id, name, color, url }) => ({ id, name, color, host: new URL(url).host })),
    },
    notes,
    lists,
    meals,
    countdowns,
  };
}

/** What to store. Throws a readable error for what a schema cannot see. */
export function contentToStore(input: ContentInput, state: BoardState): Partial<Omit<BoardState, "rev" | "frames">> {
  const { settings, notes, lists, meals, countdowns } = input;
  if (lists && Object.keys(lists).length > LIMITS.lists) throw new Told(msg("There can be at most {max} lists", { max: LIMITS.lists }));
  return {
    ...(settings
      ? {
          settings: {
            ...settings,
            calendars: settings.calendars.map((c) => {
              const url = c.url ?? state.settings.calendars.find((old) => old.id === c.id)?.url;
              if (!url) throw new Told(msg('The calendar "{name}" has no address', { name: c.name }));
              return { ...c, url };
            }),
          },
        }
      : {}),
    ...(notes ? { notes: withIds(notes, (_, n) => `n${n}`) } : {}),
    ...(lists ? { lists } : {}),
    ...(meals ? { meals: Object.fromEntries(Object.entries(meals).sort(([a], [b]) => a.localeCompare(b))) } : {}),
    ...(countdowns ? { countdowns: withIds(countdowns, (c, n) => (n === 1 ? slug(c.title) : `${slug(c.title)}-${n}`)) } : {}),
  };
}

/** Those that have an id keep it: a widget can be set to it. New ones get the first that is free. */
function withIds<T extends { id?: string }>(list: T[], idFor: (item: T, n: number) => string): (T & { id: string })[] {
  const used = new Set(list.flatMap((x) => x.id ?? []));
  return list.map((item) => {
    if (item.id) return { ...item, id: item.id };
    let n = 1;
    while (used.has(idFor(item, n))) n++;
    const id = idFor(item, n);
    used.add(id);
    return { ...item, id };
  });
}
