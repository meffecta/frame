import type { Orientation } from "../device/spec";
import type { CustomLayouts } from "../layout/default";
import { addDays } from "../time";

/**
 * What agents put on the board through the API: notes, lists, the meal plan,
 * countdowns and (optionally) a replacement layout. One small JSON document.
 * `applyOp` is the only way it changes, so the Durable Object, tests and
 * `pnpm render --state` all behave the same.
 */

export interface Note {
  id: string;
  text: string;
  /** Show in this person's row. Omitted: a note for everyone. */
  person?: string;
  /** Last local day the note is shown (YYYY-MM-DD). Omitted: until removed. */
  until?: string;
}

export interface NamedList {
  title?: string;
  items: string[];
}

export interface Countdown {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
}

export interface BoardState {
  rev: number;
  notes: Note[];
  lists: Record<string, NamedList>;
  /** Dinner per local date. */
  meals: Record<string, string>;
  countdowns: Countdown[];
  /** Layouts set through the API or the editor, for either way the frame can stand. Unset: the bundled one. */
  layouts: CustomLayouts;
}

export const LIMITS = {
  notes: 20,
  noteText: 80,
  lists: 8,
  listItems: 30,
  itemText: 40,
  mealText: 60,
  mealDays: 21,
  countdowns: 6,
  title: 40,
} as const;

export function emptyState(): BoardState {
  return { rev: 0, notes: [], lists: {}, meals: {}, countdowns: [], layouts: {} };
}

export type Op =
  | { op: "add_note"; text: string; person?: string; until?: string }
  | { op: "remove_note"; id: string }
  | { op: "clear_notes"; person?: string }
  | { op: "set_list"; list: string; title?: string; items: string[] }
  | { op: "add_list_items"; list: string; items: string[] }
  | { op: "remove_list_items"; list: string; items: string[] }
  | { op: "set_meals"; meals: { date: string; text: string }[] }
  | { op: "set_countdown"; title: string; date: string }
  | { op: "remove_countdown"; id: string }
  | { op: "set_layout"; orientation: Orientation; layout: unknown }
  | { op: "reset_layout"; orientation: Orientation };

export class StateError extends Error {}

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32) || "x"
  );
}

/** Drop what has passed: expired notes, eaten dinners, countdowns that ran out. */
export function prune(state: BoardState, today: string): BoardState {
  return {
    ...state,
    notes: state.notes.filter((n) => !n.until || n.until >= today),
    meals: Object.fromEntries(Object.entries(state.meals).filter(([date]) => date >= today)),
    countdowns: state.countdowns.filter((c) => c.date >= today),
  };
}

/** Apply one change. Pure: returns the new state and what to tell the caller. */
export function applyOp(input: BoardState, op: Op, today: string): { state: BoardState; result: Record<string, unknown> } {
  const state = prune(structuredClone(input), today);
  let result: Record<string, unknown> = {};
  switch (op.op) {
    case "add_note": {
      const text = clean(op.text, LIMITS.noteText);
      if (!text) throw new StateError("The note is empty");
      if (op.until && op.until < today) throw new StateError(`until (${op.until}) is in the past; today is ${today}`);
      if (state.notes.length >= LIMITS.notes) throw new StateError(`The board holds at most ${LIMITS.notes} notes; remove one first`);
      const used = new Set(state.notes.map((n) => n.id));
      let n = state.notes.length + 1;
      while (used.has(`n${n}`)) n++;
      const note: Note = { id: `n${n}`, text, ...(op.person ? { person: op.person } : {}), ...(op.until ? { until: op.until } : {}) };
      state.notes.push(note);
      result = { note };
      break;
    }
    case "remove_note": {
      const before = state.notes.length;
      state.notes = state.notes.filter((n) => n.id !== op.id);
      if (state.notes.length === before) throw new StateError(`No note with id "${op.id}"`);
      result = { removed: op.id };
      break;
    }
    case "clear_notes": {
      const before = state.notes.length;
      state.notes = op.person ? state.notes.filter((n) => !n.person || !same(n.person, op.person!)) : [];
      result = { removed: before - state.notes.length };
      break;
    }
    case "set_list": {
      const items = dedupe(op.items.map((i) => clean(i, LIMITS.itemText)).filter(Boolean)).slice(0, LIMITS.listItems);
      if (!state.lists[op.list] && Object.keys(state.lists).length >= LIMITS.lists) {
        throw new StateError(`The board holds at most ${LIMITS.lists} lists`);
      }
      const title = op.title ? clean(op.title, LIMITS.title) : state.lists[op.list]?.title;
      state.lists[op.list] = { ...(title ? { title } : {}), items };
      result = { list: op.list, items };
      break;
    }
    case "add_list_items": {
      if (!state.lists[op.list] && Object.keys(state.lists).length >= LIMITS.lists) {
        throw new StateError(`The board holds at most ${LIMITS.lists} lists`);
      }
      const list = state.lists[op.list] ?? { items: [] };
      const items = dedupe([...list.items, ...op.items.map((i) => clean(i, LIMITS.itemText)).filter(Boolean)]);
      if (items.length > LIMITS.listItems) throw new StateError(`A list holds at most ${LIMITS.listItems} items`);
      state.lists[op.list] = { ...list, items };
      result = { list: op.list, items };
      break;
    }
    case "remove_list_items": {
      const list = state.lists[op.list];
      if (!list) throw new StateError(`No list called "${op.list}"`);
      const items = list.items.filter((i) => !op.items.some((x) => same(x.trim(), i)));
      state.lists[op.list] = { ...list, items };
      result = { list: op.list, items, removed: list.items.length - items.length };
      break;
    }
    case "set_meals": {
      const last = addDays(today, LIMITS.mealDays);
      for (const m of op.meals) {
        if (m.date < today || m.date > last) throw new StateError(`Meal date ${m.date} must be between ${today} and ${last}`);
        const text = clean(m.text, LIMITS.mealText);
        if (text) state.meals[m.date] = text;
        else delete state.meals[m.date];
      }
      state.meals = Object.fromEntries(Object.entries(state.meals).sort(([a], [b]) => a.localeCompare(b)));
      result = { meals: state.meals };
      break;
    }
    case "set_countdown": {
      const title = clean(op.title, LIMITS.title);
      if (!title) throw new StateError("The countdown needs a title");
      if (op.date < today) throw new StateError(`date (${op.date}) is in the past; today is ${today}`);
      const id = slug(title);
      const rest = state.countdowns.filter((c) => c.id !== id);
      if (rest.length >= LIMITS.countdowns) throw new StateError(`The board holds at most ${LIMITS.countdowns} countdowns`);
      state.countdowns = [...rest, { id, title, date: op.date }].sort((a, b) => a.date.localeCompare(b.date));
      result = { countdown: { id, title, date: op.date } };
      break;
    }
    case "remove_countdown": {
      const before = state.countdowns.length;
      state.countdowns = state.countdowns.filter((c) => c.id !== op.id && c.id !== slug(op.id));
      if (state.countdowns.length === before) throw new StateError(`No countdown with id "${op.id}"`);
      result = { removed: op.id };
      break;
    }
    case "set_layout":
      state.layouts[op.orientation] = op.layout;
      break;
    case "reset_layout":
      delete state.layouts[op.orientation];
      break;
  }
  state.rev = input.rev + 1;
  return { state, result };
}

function dedupe(items: string[]): string[] {
  const out: string[] = [];
  for (const i of items) if (!out.some((o) => same(o, i))) out.push(i);
  return out;
}

/** Where the state lives: a Durable Object in production, memory in tests and scripts. */
export interface StateStore {
  get(): Promise<BoardState>;
  apply(op: Op, today: string): Promise<{ state: BoardState; result: Record<string, unknown> }>;
}

export class MemoryStateStore implements StateStore {
  constructor(private state: BoardState = emptyState()) {}
  async get() {
    return this.state;
  }
  async apply(op: Op, today: string) {
    const r = applyOp(this.state, op, today);
    this.state = r.state;
    return r;
  }
}
