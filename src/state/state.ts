import type { Message } from "../../languages/text";
import { emptySettings, type Settings } from "../content";
import { BOARDS, type Board, boardKey, type FrameModel, orientationOf, WAYS } from "../device/spec";
import { type FrameOptions, type Frames, frameIn, framesOf, labelOf, MAX_FRAMES, newFrame } from "../frames";
import { BUNDLED } from "../layout/bundled";
import type { Repeat } from "../repeat-schema";
import { showsOf } from "../shows";
import type { Plan } from "../shows-schema";
import { addDays } from "../time";
import { msg, Told } from "../told";
import { LIMITS } from "./limits";

/**
 * Everything that is set while the system runs: the content all frames share
 * (settings, notes, lists, the meal plan and occasions to count down to), the
 * layouts, and the frames that show them. One small JSON document. Notes, lists, meals,
 * occasions and layouts can be changed by agents too.
 * `applyOp` is the only way it changes, so the Durable Object, tests and
 * `pnpm render --state` all behave the same.
 */

export interface Note {
  id: string;
  text: string;
  /** Show in this person's row. Omitted: a note for everyone. */
  person?: string;
  /** Show it on the days it falls on, and the day before as something for tomorrow. Omitted: every day. */
  repeat?: Repeat;
  /** With `repeat`: whose turn it is goes round among these, one time each. Takes the place of `person`. */
  turns?: string[];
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
  /** People, calendars, place and the like. Holds the calendars' addresses and the WiFi passwords: never hand it out whole. */
  settings: Settings;
  notes: Note[];
  lists: Record<string, NamedList>;
  /** Dinner per local date. */
  meals: Record<string, string>;
  countdowns: Countdown[];
  /** By id (src/layout/library.ts). Any frame of the right kind can show them. */
  layouts: Record<string, unknown>;
  frames: Frames;
}

/** Where it is kept. */
export const STATE = "content";

export function emptyState(): BoardState {
  return { rev: 0, settings: emptySettings(), notes: [], lists: {}, meals: {}, countdowns: [], layouts: {}, frames: {} };
}

/** What is stored, with nothing for the parts that are newer than it. */
export function whole(stored?: Partial<BoardState>): BoardState {
  const empty = emptyState();
  return { ...empty, ...stored, settings: { ...empty.settings, ...stored?.settings } };
}

export type Op =
  | { op: "add_note"; text: string; person?: string; repeat?: Repeat; turns?: string[]; until?: string }
  | { op: "remove_note"; id: string }
  | { op: "clear_notes"; person?: string }
  | { op: "set_list"; list: string; title?: string; items: string[] }
  | { op: "add_list_items"; list: string; items: string[] }
  | { op: "remove_list_items"; list: string; items: string[] }
  | { op: "set_meals"; meals: { date: string; text: string }[] }
  | { op: "set_countdown"; title: string; date: string }
  | { op: "remove_countdown"; id: string }
  /** From the editor: these parts of the content as they are to be, checked by the caller. */
  | { op: "set_content"; content: Partial<Pick<BoardState, "settings" | "notes" | "lists" | "meals" | "countdowns">> }
  /** From a file: all of the content, the layouts and the frames. Checked by the caller. */
  | { op: "restore"; content: Omit<BoardState, "rev"> }
  /** A frame that is new. With `replaces`, it takes over what was arranged before any frame had called. */
  | { op: "add_frame"; frame: string; model: FrameModel; replaces?: string }
  /** Its settings, or what it shows, or both. */
  | { op: "set_frame"; frame: string; options?: FrameOptions; shows?: Plan }
  | { op: "remove_frame"; frame: string }
  /** Checked by the caller. Without an id it is a new one. */
  | { op: "set_layout"; id?: string; layout: unknown }
  /** A standard one goes back to how it came. */
  | { op: "remove_layout"; id: string };

export class StateError extends Told {}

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
      const { person, repeat, turns, until } = op;
      const note: Note = {
        id: `n${n}`,
        text,
        ...(person ? { person } : {}),
        ...(repeat ? { repeat } : {}),
        ...(turns ? { turns } : {}),
        ...(until ? { until } : {}),
      };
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
    case "set_content":
    case "restore":
      Object.assign(state, op.content);
      state.countdowns.sort((a, b) => a.date.localeCompare(b.date));
      break;
    case "add_frame": {
      const { [op.replaces ?? ""]: before, ...others } = op.replaces ? framesOf(state.frames) : state.frames;
      if (frameIn(others, op.frame)) throw new StateError(msg('There is a frame called "{name}" already', { name: op.frame }));
      if (Object.keys(others).length >= MAX_FRAMES) throw new StateError(msg("There can be at most {max} frames", { max: MAX_FRAMES }));
      // Layouts made for the other model do not fit.
      const shows = before?.model === op.model ? before.shows : {};
      state.frames = { ...others, [op.frame]: { ...newFrame(op.model), ...before, model: op.model, shows } };
      result = { frame: op.frame };
      break;
    }
    case "set_frame": {
      const { model, shows, ...options } = known(state, op.frame);
      const frame = { ...(op.options ?? options), model, shows: op.shows ?? shows };
      const wrong = misplaced(state.layouts, frame);
      if (wrong) throw new StateError(wrong);
      state.frames[op.frame] = frame;
      break;
    }
    case "remove_frame":
      known(state, op.frame);
      delete state.frames[op.frame];
      break;
    case "set_layout": {
      const now = op.id === undefined ? undefined : headOf(state.layouts, op.id);
      if (op.id !== undefined && !now) throw new StateError(`No layout "${op.id}"`);
      const next = { ...now, ...headOfRaw(op.layout) };
      const name = clean(next.name ?? "", LIMITS.title);
      if (!name) throw new StateError(msg("The layout needs a name"));
      if (now && boardKey(now) !== boardKey(next))
        throw new StateError(msg('"{name}" is made for another kind of frame', { name: now.name ?? op.id! }));
      const there = layoutIds(state.layouts).some((id) => {
        const other = headOf(state.layouts, id)!;
        return id !== op.id && boardKey(other) === boardKey(next) && same(other.name ?? "", name);
      });
      if (there) throw new StateError(msg('There is a layout called "{name}" already', { name }));
      if (!now && Object.keys(state.layouts).length >= LIMITS.layouts)
        throw new StateError(msg("There can be at most {max} layouts", { max: LIMITS.layouts }));
      let id = op.id ?? slug(name);
      for (let n = 2; !now && headOf(state.layouts, id); n++) id = `${slug(name)}-${n}`;
      state.layouts[id] = { ...(op.layout as object), name };
      result = { id, name };
      break;
    }
    case "remove_layout": {
      if (!Object.hasOwn(state.layouts, op.id)) throw new StateError(`No layout "${op.id}" to remove`);
      const frames = Object.entries(state.frames).filter(([, f]) => shownBy(f).has(op.id));
      if (!Object.hasOwn(BUNDLED, op.id) && frames.length > 0) {
        const names = frames.map(([name, f]) => labelOf(name, f)).join(", ");
        throw new StateError(msg("It is shown by {frames}. Choose another layout there first", { frames: names }));
      }
      delete state.layouts[op.id];
      result = { removed: op.id };
      break;
    }
  }
  state.rev = input.rev + 1;
  return { state, result };
}

/** The frame, or an error. The one that is there before any has called counts, and is written down now. */
function known(state: BoardState, name: string) {
  state.frames = framesOf(state.frames);
  const frame = frameIn(state.frames, name);
  if (!frame) throw new StateError(`No frame called "${name}". Frames: ${Object.keys(state.frames).join(", ")}`);
  return frame;
}

/** What the rules here need to know of a layout. The rest has been checked by whoever saves it. */
type Head = Board & { name?: string };
function headOfRaw(raw: unknown): Head {
  const { name, frame = "L", orientation = "portrait" } = raw as Partial<Head>;
  return { ...(name ? { name } : {}), frame, orientation };
}
/** A layout that is there, saved or bundled. */
function headOf(layouts: BoardState["layouts"], id: string): Head | undefined {
  const raw = Object.hasOwn(layouts, id) ? layouts[id] : Object.hasOwn(BUNDLED, id) ? BUNDLED[id] : undefined;
  return raw === undefined ? undefined : headOfRaw(raw);
}
const layoutIds = (layouts: BoardState["layouts"]) => [...new Set([...BOARDS.map(boardKey), ...Object.keys(layouts)])];

type Showing = Pick<Frames[string], "model" | "shows">;
/** The layouts a frame can come to show. */
const shownBy = (frame: Showing): Set<string> =>
  new Set(
    WAYS.flatMap((way) => {
      const { always, times } = showsOf(frame, way);
      return [always, ...times.map((t) => t.layout)];
    }),
  );

/** What is wrong with the layouts a frame is to show, if anything: they have to be there, and be made for it. */
export function misplaced(layouts: BoardState["layouts"], frame: Showing): Message | undefined {
  for (const way of WAYS) {
    const { always, times } = showsOf(frame, way);
    for (const id of [always, ...times.map((t) => t.layout)]) {
      const head = headOf(layouts, id);
      if (!head) return msg('There is no layout "{id}"', { id });
      if (boardKey(head) !== boardKey({ frame: frame.model, orientation: orientationOf(way) }))
        return msg('"{name}" is made for another kind of frame, or for another way to stand', { name: head.name ?? id });
    }
  }
  return undefined;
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
