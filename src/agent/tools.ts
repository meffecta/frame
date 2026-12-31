import { z } from "zod";
import type { Config } from "../config";
import { sleepSecondsUntilNextWake } from "../device/schedule";
import { type Board, boardKey, type FrameModel, orientationOf, PANELS, sizeOf, WAYS } from "../device/spec";
import { TURNS_FIT, Turns, turnsFit } from "../editor/content";
import { type Frame, frameIn, framesOf, newFrame, wakesOf } from "../frames";
import { place } from "../layout/engine";
import { type LibraryLayout, libraryOf, resolveLayout } from "../layout/library";
import { type AnyWidget, type Layout, layoutJsonSchema, parseLayout } from "../layout/schema";
import { withRow } from "../people";
import type { Standing } from "../pipeline";
import { Repeat } from "../repeat-schema";
import { MAX_TIMES, sameAs, showsOf, timeText } from "../shows";
import { Shows } from "../shows-schema";
import { LIMITS } from "../state/limits";
import { type Op, prune, StateError, type StateStore, slug } from "../state/state";
import { localDateKey, localParts } from "../time";
import { msg, Told } from "../told";

/**
 * What agents can do to the board. One list of tools, exposed three ways:
 * POST /api/tools/<name>, the OpenAPI document at /api/openapi.json, and MCP
 * at /mcp. Inputs are validated here; state changes go through applyOp.
 */

export interface ToolContext {
  config: Config;
  now: Date;
  state: StateStore;
  /** Every frame in use and how it stands, the one that called last first. There is always one. */
  boards(): Promise<Standing[]>;
  /** Render with the current state and store the image of every frame in use. */
  refresh(): Promise<{ changed: boolean; problems: string[] }>;
  /** Render a layout without storing anything. Returns what is wrong with it, if anything. */
  tryLayout(layout: unknown): Promise<string[]>;
}

export class ToolError extends Told {}

export interface Tool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: S;
  readOnly: boolean;
  run(input: z.output<S>, ctx: ToolContext): Promise<Record<string, unknown>>;
}

/** Checks a tool against its own input schema, then forgets the schema type so tools can share a list. */
const tool = <S extends z.ZodType>(t: Tool<S>): Tool => t as unknown as Tool;

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date like 2026-12-24")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "is not a real date");
const listName = z
  .string()
  .regex(/^[a-z0-9-]{1,32}$/, "must be lower-case letters, digits or dashes")
  .default("shopping")
  .describe('Which list. "shopping" is the one the bundled layouts show.');
const items = z.array(z.string().min(1).max(LIMITS.itemText)).min(1).max(LIMITS.listItems);
const none = z.object({}).strict();
const frame = z.string().min(1).max(40).optional();
const layoutName = z.string().min(1).max(60);

const today = (ctx: ToolContext) => localDateKey(ctx.now, ctx.config.timezone);

/** The person's name as it is written under Content, or an error naming who has a row on the board. */
function person(name: string | undefined, ctx: ToolContext): string | undefined {
  if (!name) return undefined;
  const people = withRow(ctx.config.people);
  const found = people.find((p) => p.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  if (found) return found.name;
  const names = people.map((p) => p.name).join(", ");
  throw new ToolError(names ? `Nobody called "${name}" on the board. People: ${names}` : "No people have been added, so leave person out");
}

/** When the first of the frames in use wakes. */
async function nextWake(ctx: ToolContext): Promise<{ at: string; local: string }> {
  const { frames } = await ctx.state.get();
  const times = (await ctx.boards()).map(({ name, way }) => {
    const frame = frameIn(framesOf(frames), name);
    return frame ? wakesOf(frame, way) : ctx.config.wakeTimes;
  });
  return wakeAfter(ctx.now, Math.min(...times.map((t) => sleepSecondsUntilNextWake(ctx.now, t, ctx.config.timezone))), ctx.config.timezone);
}

export function wakeAfter(now: Date, seconds: number, timezone: string): { at: string; local: string } {
  const at = new Date(Math.round((now.getTime() + seconds * 1000) / 60_000) * 60_000); // wakes are on whole minutes
  const p = localParts(at, timezone);
  return { at: at.toISOString(), local: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` };
}

async function layoutsInUse(ctx: ToolContext) {
  const { layouts } = await ctx.state.get();
  return (await ctx.boards()).map((board) => ({ ...board, ...resolveLayout(layouts, board, board.layout) }));
}

/** The frame that is meant, by its name or by what people call it. Unsaid: the only one there is, of that model if one is given. */
async function whichFrame(asked: string | undefined, ctx: ToolContext, model?: FrameModel): Promise<[string, Frame]> {
  const all = Object.entries(framesOf((await ctx.state.get()).frames));
  const listed = all.map(([name, f]) => (f.label ? `${name} (${f.label})` : name)).join(", ");
  if (asked !== undefined) {
    const same = (s: string | undefined) => s?.toLocaleLowerCase() === asked.trim().toLocaleLowerCase();
    const found = all.find(([name]) => same(name)) ?? all.find(([, f]) => same(f.label));
    if (!found) throw new ToolError(`No frame called "${asked}". Frames: ${listed}`);
    return found;
  }
  const fitting = all.filter(([, f]) => model === undefined || f.model === model);
  if (fitting.length === 1) return fitting[0];
  if (fitting.length === 0) throw new ToolError(`None of the frames is an ${PANELS[model!].name}. Frames: ${listed}`);
  throw new ToolError(`Say which frame. Frames: ${listed}`);
}

/** What a layout is made for, as an agent reads it. */
const madeFor = ({ frame, orientation }: Board) => `${PANELS[frame].name}, ${orientation}`;
const called = (l: LibraryLayout) => l.layout.name ?? l.id;

/** The layout that is meant, by its name or its id. Names can be the same for different boards. */
async function whichLayout(asked: string, ctx: ToolContext, board?: Board): Promise<LibraryLayout> {
  const all = libraryOf((await ctx.state.get()).layouts);
  const byId = all.find((l) => l.id === asked);
  if (byId) return byId;
  const named = all.filter((l) => called(l).toLocaleLowerCase() === asked.trim().toLocaleLowerCase());
  const found = board && named.length > 1 ? named.filter((l) => boardKey(l.layout) === boardKey(board)) : named;
  if (found.length === 1) return found[0];
  const listed = (ls: LibraryLayout[]) => ls.map((l) => `${l.id} (${called(l)}, for ${madeFor(l.layout)})`).join("; ");
  throw new ToolError(
    found.length > 1
      ? `Several layouts are called "${asked}". Use the id: ${listed(found)}`
      : `No layout called "${asked}". Layouts: ${listed(all)}`,
  );
}

/** A layout can be saved that no frame shows now. Then say so. */
async function notInUse(id: string, ctx: ToolContext): Promise<string | undefined> {
  const boards = await ctx.boards();
  if (boards.some((b) => b.layout === id)) return undefined;
  const frames = Object.entries(framesOf((await ctx.state.get()).frames));
  const planned = frames.filter(([, f]) => WAYS.some((way) => usedIn(showsOf(f, way), id))).map(([name]) => `"${name}"`);
  return planned.length > 0
    ? `Saved. No frame shows it right now; ${planned.join(" and ")} will at another time or when turned.`
    : "Saved, but no frame shows this layout. Use set_schedule to choose it for one.";
}
const usedIn = ({ always, times }: Shows, id: string) => always === id || times.some((t) => t.layout === id);

/** Refuses a layout that is not valid, does not fit or cannot be drawn. */
export async function checkLayout(raw: unknown, ctx: Pick<ToolContext, "tryLayout">): Promise<Layout> {
  const { layout, problems } = parseLayout(raw);
  if (!layout) throw new ToolError(msg("The layout is not valid: {why}", { why: problems.join("; ") }));
  const fit = place(layout).problems;
  if (fit.length > 0) throw new ToolError(msg("The layout does not fit the panel: {why}", { why: fit.join("; ") }));
  const broken = await ctx.tryLayout(raw);
  if (broken.length > 0) throw new ToolError(msg("The layout could not be drawn: {why}", { why: broken.join("; ") }));
  return layout;
}

/** A countdown that is set to another occasion does not show this one. */
const countdownShown = (title: string) => (widgets: AnyWidget[]) =>
  widgets.some((w) => w.type === "countdown" && (!w.occasion || w.occasion === slug(title)))
    ? undefined
    : 'Saved, but not drawn: no frame has a "countdown" widget, or only one that is set to another occasion. See get_layout.';

/** What a frame shows, for each way to stand, in words: "weekdays 05:00–12:00". */
function schedule(own: Frame, nameOf: (id: string) => string) {
  const ways = WAYS.map((way) => {
    if (sameAs(way, own.shows) !== way) return [way, `the same as ${sameAs(way, own.shows)}`];
    const { always, times } = showsOf(own, way);
    return [way, { always: nameOf(always), times: times.map((t) => ({ when: timeText(t), layout: nameOf(t.layout) })) }];
  });
  return Object.fromEntries(ways);
}

/** Apply a change, redraw, and say when the frame will show it and whether the layout shows it at all. */
async function change(ctx: ToolContext, op: Op, warn?: (widgets: AnyWidget[]) => string | undefined | Promise<string | undefined>) {
  const { result } = await ctx.state.apply(op, today(ctx));
  return { ...result, frame: await shown(ctx, warn) };
}

async function shown(ctx: ToolContext, warn?: (widgets: AnyWidget[]) => string | undefined | Promise<string | undefined>) {
  const r = await ctx.refresh();
  const wake = await nextWake(ctx);
  const hint = await warn?.((await layoutsInUse(ctx)).flatMap((l) => l.layout.rows.flatMap((row) => row.widgets)));
  return {
    imageChanged: r.changed,
    nextWake: wake.at,
    note: `Saved. The frame is e-paper and asleep between wakes; it shows this at its next wake, ${wake.local}.`,
    ...(hint ? { warning: hint } : {}),
  };
}

const needs = (type: AnyWidget["type"], what: string) => (widgets: AnyWidget[]) =>
  widgets.some((w) => w.type === type)
    ? undefined
    : `Saved, but the current layout has no "${type}" widget, so ${what} not drawn. See get_layout.`;

export const tools: readonly Tool[] = [
  tool({
    name: "get_board",
    description:
      "Read what is on the frames that agents control: notes, lists, the dinner plan and countdowns, plus today's date, the people on the board, the layouts there are, the frames in use with which layouts each shows and when, and when they wake next. Call this first.",
    input: none,
    readOnly: true,
    async run(_input, ctx) {
      const state = prune(await ctx.state.get(), today(ctx));
      const layouts = await layoutsInUse(ctx);
      const frames = framesOf(state.frames);
      const library = libraryOf(state.layouts);
      const nameOf = (id: string) => library.find((l) => l.id === id)?.layout.name ?? id;
      return {
        today: today(ctx),
        timezone: ctx.config.timezone,
        people: withRow(ctx.config.people).map((p) => p.name),
        notes: state.notes,
        lists: state.lists,
        meals: state.meals,
        countdowns: state.countdowns,
        layouts: library.map((l) => ({ id: l.id, name: called(l), madeFor: madeFor(l.layout) })),
        frames: layouts.map(({ name, way, id, layout }) => ({
          frame: name,
          ...(frameIn(frames, name)?.label ? { label: frameIn(frames, name)!.label } : {}),
          model: PANELS[layout.frame].name,
          orientation: way,
          shows: layout.name ?? id,
          schedule: schedule(frameIn(frames, name) ?? newFrame(layout.frame), nameOf),
          widgets: layout.rows.flatMap((r) => r.widgets.map((w) => w.type)),
        })),
        nextWake: (await nextWake(ctx)).at,
        calendar: "Events and appointments come from calendars. Add those with a calendar tool; use notes for short reminders.",
      };
    },
  }),
  tool({
    name: "add_note",
    description:
      "Put a short reminder on the frame. With person it is shown in bold in that person's row for today; without, it goes in the notes for everyone. Use until for notes that should disappear by themselves, and repeat for what comes back, such as the bins every other Thursday: that is shown on the day, and the day before as something for tomorrow.",
    input: z
      .object({
        text: z.string().min(1).max(LIMITS.noteText).describe("The reminder, in the language of the board. Keep it to a few words."),
        person: z.string().max(40).optional().describe("A name from get_board's people."),
        until: date.optional().describe("Last day to show the note (YYYY-MM-DD). Omit to keep it until removed."),
        repeat: Repeat.optional().describe(
          'When it comes back. { "from": "2026-12-10", "every": 2, "unit": "week" } is every other week on the weekday of that date; "days": [1, 3] with "week" is Mondays and Wednesdays.',
        ),
        turns: Turns.optional().describe(
          "With repeat, instead of person: names from get_board's people who take turns, the first one first.",
        ),
      })
      .strict()
      .refine(turnsFit, TURNS_FIT),
    readOnly: false,
    run: ({ text, repeat, until, ...input }, ctx) => {
      const turns = input.turns?.map((name) => person(name, ctx)!);
      return change(ctx, { op: "add_note", text, person: person(input.person, ctx), repeat, turns, until }, (w) =>
        w.some((x) => x.type === "notes" || x.type === "people")
          ? undefined
          : 'Saved, but the current layout has neither a "notes" nor a "people" widget, so notes are not drawn.',
      );
    },
  }),
  tool({
    name: "remove_note",
    description: "Remove one note by its id (ids are in get_board).",
    input: z.object({ id: z.string().min(1).max(16) }).strict(),
    readOnly: false,
    run: (input, ctx) => change(ctx, { op: "remove_note", id: input.id }),
  }),
  tool({
    name: "clear_notes",
    description: "Remove all notes, or all notes for one person.",
    input: z.object({ person: z.string().max(40).optional() }).strict(),
    readOnly: false,
    run: (input, ctx) => change(ctx, { op: "clear_notes", person: person(input.person, ctx) }),
  }),
  tool({
    name: "set_list",
    description:
      "Replace a whole list, for example the shopping list. An empty list is allowed with remove_list_items; this needs at least one item.",
    input: z
      .object({ list: listName, title: z.string().max(LIMITS.title).optional().describe("Heading shown above the list."), items })
      .strict(),
    readOnly: false,
    run: (input, ctx) =>
      change(ctx, { op: "set_list", list: input.list, title: input.title, items: input.items }, (w) =>
        w.some((x) => x.type === "list" && x.list === input.list)
          ? undefined
          : `Saved, but the current layout has no "list" widget for "${input.list}", so it is not drawn. See get_layout.`,
      ),
  }),
  tool({
    name: "add_list_items",
    description: "Add items to a list (created if missing). Items already on the list are not repeated.",
    input: z.object({ list: listName, items }).strict(),
    readOnly: false,
    run: (input, ctx) =>
      change(ctx, { op: "add_list_items", list: input.list, items: input.items }, (w) =>
        w.some((x) => x.type === "list" && x.list === input.list)
          ? undefined
          : `Saved, but the current layout has no "list" widget for "${input.list}", so it is not drawn. See get_layout.`,
      ),
  }),
  tool({
    name: "remove_list_items",
    description: "Take items off a list, for example what has been bought. Matching ignores case.",
    input: z.object({ list: listName, items }).strict(),
    readOnly: false,
    run: (input, ctx) => change(ctx, { op: "remove_list_items", list: input.list, items: input.items }),
  }),
  tool({
    name: "set_meals",
    description:
      "Set dinner (or the school lunch, or whatever is planned by day) for one or more dates. Other dates are left as they are; an empty text clears that date.",
    input: z
      .object({
        meals: z
          .array(z.object({ date, text: z.string().max(LIMITS.mealText) }).strict())
          .min(1)
          .max(LIMITS.mealDays),
      })
      .strict(),
    readOnly: false,
    run: (input, ctx) => change(ctx, { op: "set_meals", meals: input.meals }, needs("meals", "the dinner plan is")),
  }),
  tool({
    name: "set_countdown",
    description: "Count down the days to a dated occasion (a holiday, a birthday, a trip). Setting the same title again moves its date.",
    input: z.object({ title: z.string().min(1).max(LIMITS.title), date }).strict(),
    readOnly: false,
    run: (input, ctx) => change(ctx, { op: "set_countdown", title: input.title, date: input.date }, countdownShown(input.title)),
  }),
  tool({
    name: "remove_countdown",
    description: "Remove a countdown by its id (ids are in get_board).",
    input: z.object({ id: z.string().min(1).max(40) }).strict(),
    readOnly: false,
    run: (input, ctx) => change(ctx, { op: "remove_countdown", id: input.id }),
  }),
  tool({
    name: "get_layout",
    description:
      "Read a layout, the file that decides what is shown and where, with the JSON Schema that describes every widget and option. Read this before set_layout.",
    input: z
      .object({
        layout: layoutName.optional().describe("Its name or id, from get_board. Omit for the one a frame shows now."),
        frame: frame.describe("Without layout: the frame, from get_board. Omit when there is only one."),
      })
      .strict(),
    readOnly: true,
    async run(input, ctx) {
      let wanted = input.layout;
      if (wanted === undefined) {
        const [name] = await whichFrame(input.frame, ctx);
        const board = (await ctx.boards()).find((b) => b.name === name);
        if (!board) throw new ToolError(`"${name}" has not called yet, so it shows nothing. Say which layout`);
        wanted = board.layout;
      }
      const { id, layout, standard, original } = await whichLayout(wanted, ctx);
      return {
        id,
        madeFor: madeFor(layout),
        standard,
        custom: !original,
        layout,
        panel: { ...sizeOf(layout), colours: ["black", "white", "red", "yellow", "blue", "green"] },
        schema: layoutJsonSchema(),
      };
    },
  }),
  tool({
    name: "set_layout",
    description:
      'Change a layout, or add one. Every frame that shows it changes. The layout is validated and test-rendered first; if anything is wrong nothing changes and the problems are returned. In the layout, "frame" is the model it is made for and "orientation" whether that is upright or on its side. Row heights must add up to the height get_layout gives as panel, for example 1600 px for the L in portrait and 1000 for the 7 (use one "fill" row). A new layout is not shown until set_schedule chooses it.',
    input: z
      .object({
        layout: z.record(z.string(), z.unknown()).describe("A layout object as described by get_layout's schema."),
        name: layoutName
          .optional()
          .describe(
            "Which layout to change, by its name or id. One that does not exist is added under this name. Omit to go by the name in the layout.",
          ),
      })
      .strict(),
    readOnly: false,
    async run(input, ctx) {
      const layout = await checkLayout(input.layout, ctx);
      const asked = input.name ?? layout.name;
      if (!asked) throw new ToolError("Give the layout a name");
      const same = (l: LibraryLayout) =>
        l.id === asked || (called(l).toLocaleLowerCase() === asked.trim().toLocaleLowerCase() && boardKey(l.layout) === boardKey(layout));
      const there = libraryOf((await ctx.state.get()).layouts).find(same);
      // Under its id it can be given another name.
      const name = there?.id === asked ? (layout.name ?? called(there)) : asked;
      let id = there?.id;
      const op: Op = { op: "set_layout", ...(id ? { id } : {}), layout: { ...input.layout, name } };
      const { result } = await ctx.state.apply(op, today(ctx));
      id = String(result.id);
      return { ...result, added: !there, frame: await shown(ctx, () => notInUse(id!, ctx)) };
    },
  }),
  tool({
    name: "remove_layout",
    description:
      "Remove a layout that no frame is set to show. A standard one cannot go away: it goes back to how it came, and that can be done while it is shown.",
    input: z.object({ layout: layoutName.describe("Its name or id, from get_board.") }).strict(),
    readOnly: false,
    run: async (input, ctx) => change(ctx, { op: "remove_layout", id: (await whichLayout(input.layout, ctx)).id }),
  }),
  tool({
    name: "set_schedule",
    description:
      "Choose which layouts a frame shows, and when. One is for all the time, and others take its place at certain times: hours, days of the week or both. This replaces what was set for that way to stand; read it in get_board first. Each time also wakes the frame when it starts and ends.",
    input: z
      .object({
        frame: frame.describe("Name of the frame, from get_board. Omit when there is only one."),
        orientation: z
          .enum(WAYS)
          .optional()
          .describe(
            'For when the frame stands this way. "-over" is turned upside down, and shows the same as the right way up until it is set. Omit for the way it stands now.',
          ),
        always: layoutName
          .optional()
          .describe(
            "Name or id of the layout for all the time. Omit both this and times to go back to the standard one or, turned over, to the same as the right way up.",
          ),
        times: z
          .array(
            z
              .object({
                layout: layoutName.describe("Name or id of the layout."),
                days: z
                  .array(z.number().int().min(1).max(7))
                  .min(1)
                  .max(7)
                  .optional()
                  .describe("Days it starts on, 1 is Monday. Omit for every day."),
                from: z.string().optional().describe("Local time like 05:00. Omit from and to for the whole day."),
                to: z.string().optional().describe("Local time like 12:00. Earlier than from: the next day."),
              })
              .strict(),
          )
          .max(MAX_TIMES)
          .optional()
          .describe(
            'They must not overlap. Weekday mornings: { "layout": "Morning", "days": [1, 2, 3, 4, 5], "from": "05:00", "to": "12:00" }.',
          ),
      })
      .strict(),
    readOnly: false,
    async run(input, ctx) {
      const [name, own] = await whichFrame(input.frame, ctx);
      const way = input.orientation ?? (await ctx.boards()).find((b) => b.name === name)?.way ?? "portrait";
      const board = { frame: own.model, orientation: orientationOf(way) };
      const { [way]: _, ...shows } = own.shows;
      if (input.always !== undefined || input.times?.length) {
        const idOf = async (asked: string) => (await whichLayout(asked, ctx, board)).id;
        const parsed = Shows.safeParse({
          always: input.always === undefined ? showsOf(own, way).always : await idOf(input.always),
          times: await Promise.all((input.times ?? []).map(async (t) => ({ ...t, layout: await idOf(t.layout) }))),
        });
        if (!parsed.success) throw new ToolError(parsed.error.issues.map((i) => i.message).join("; "));
        Object.assign(shows, { [way]: parsed.data });
      }
      return change(ctx, { op: "set_frame", frame: name, shows });
    },
  }),
  tool({
    name: "refresh",
    description:
      "Fetch weather and calendars again and redraw now, instead of waiting for the next scheduled redraw. The frame still only shows it at its next wake.",
    input: none,
    readOnly: false,
    async run(_input, ctx) {
      const r = await ctx.refresh();
      return { imageChanged: r.changed, problems: r.problems, nextWake: (await nextWake(ctx)).at };
    },
  }),
];

export type CallResult =
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; code: "unknown_tool" | "invalid_input" | "failed"; error: string };

/** Validate and run a tool. Never throws for anything the caller did wrong. */
export async function callTool(name: string, args: unknown, ctx: ToolContext): Promise<CallResult> {
  const t = tools.find((x) => x.name === name);
  if (!t) return { ok: false, code: "unknown_tool", error: `No tool called "${name}". Tools: ${tools.map((x) => x.name).join(", ")}` };
  const parsed = t.input.safeParse(args ?? {});
  if (!parsed.success) {
    const error = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return { ok: false, code: "invalid_input", error };
  }
  try {
    return { ok: true, result: await t.run(parsed.data, ctx) };
  } catch (e) {
    if (e instanceof ToolError || e instanceof StateError) return { ok: false, code: "failed", error: e.message };
    throw e;
  }
}

export function toolSchemas(): { name: string; description: string; readOnly: boolean; inputSchema: Record<string, unknown> }[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    readOnly: t.readOnly,
    inputSchema: stripMeta(z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>),
  }));
}

function stripMeta(schema: Record<string, unknown>): Record<string, unknown> {
  const { $schema: _drop, ...rest } = schema;
  return rest;
}

export const INSTRUCTIONS =
  "This is one or more e-paper frames on the wall. They show the weather, everyone's day and a few things to remember. Notes, lists, meals and countdowns are shared by all of them; each frame shows a layout that decides which of them are seen, and can change layout by the time, the day of the week and how it stands. " +
  "Call get_board first: it gives today's date, the people and what is already there. Keep texts short and in the language of the board; a frame is read from across a room. " +
  "A frame wakes only a few times a day, so a change is visible at the next wake, not at once. Appointments belong in a calendar, not here.";
