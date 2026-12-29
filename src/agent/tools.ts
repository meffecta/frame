import { z } from "zod";
import type { Config } from "../config";
import { sleepSecondsUntilNextWake } from "../device/schedule";
import { type Board, FRAMES, ORIENTATIONS, PANELS, sizeOf } from "../device/spec";
import { resolveLayout } from "../layout/default";
import { place } from "../layout/engine";
import { type AnyWidget, layoutJsonSchema, parseLayout } from "../layout/schema";
import { LIMITS, type Op, prune, StateError, type StateStore } from "../state/state";
import { localDateKey, localParts } from "../time";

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
  boards(): Promise<Board[]>;
  /** Render with the current state and store the image for the frame. */
  refresh(): Promise<{ changed: boolean; problems: string[] }>;
  /** Render a layout without storing anything. Returns what is wrong with it, if anything. */
  tryLayout(layout: unknown): Promise<string[]>;
}

export class ToolError extends Error {}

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
const whichBoard = z
  .object({
    frame: z
      .enum(FRAMES)
      .optional()
      .describe('Which frame: "L" is the 13.3-inch OpenPaper L, "7" the OpenPaper 7. Omit for the one in use (the one that called last).'),
    orientation: z
      .enum(ORIENTATIONS)
      .optional()
      .describe("Each way the frame can stand has a layout of its own. Omit for the way it stands now."),
  })
  .strict();

const today = (ctx: ToolContext) => localDateKey(ctx.now, ctx.config.timezone);

/** The person's name as configured, or an error naming who is on the board. */
function person(name: string | undefined, ctx: ToolContext): string | undefined {
  if (!name) return undefined;
  const found = ctx.config.people.find((p) => p.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  if (found) return found.name;
  const names = ctx.config.people.map((p) => p.name).join(", ");
  throw new ToolError(
    names ? `Nobody called "${name}" on the board. People: ${names}` : "No people are configured (PEOPLE), so leave person out",
  );
}

function nextWake(ctx: ToolContext): { at: string; local: string } {
  const ms = ctx.now.getTime() + sleepSecondsUntilNextWake(ctx.now, ctx.config.wakeTimes, ctx.config.timezone) * 1000;
  const at = new Date(Math.round(ms / 60_000) * 60_000); // wakes are on whole minutes
  const p = localParts(at, ctx.config.timezone);
  return { at: at.toISOString(), local: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` };
}

async function layoutsInUse(ctx: ToolContext) {
  const { layouts } = await ctx.state.get();
  return (await ctx.boards()).map((board) => resolveLayout(layouts, board));
}

async function boardFor(asked: z.output<typeof whichBoard>, ctx: ToolContext): Promise<Board> {
  const boards = await ctx.boards();
  const frame = asked.frame ?? boards[0].frame;
  return { frame, orientation: asked.orientation ?? boards.find((b) => b.frame === frame)?.orientation ?? "portrait" };
}

const describe = ({ frame, orientation }: Board) => `the ${PANELS[frame].name} in ${orientation}`;

/** A layout can be saved for a frame that is not there, or that stands the other way. Then say so. */
async function notInUse(board: Board, ctx: ToolContext): Promise<string | undefined> {
  const boards = await ctx.boards();
  if (boards.some((b) => b.frame === board.frame && b.orientation === board.orientation)) return undefined;
  return `This layout is for ${describe(board)}. In use now: ${boards.map(describe).join(" and ")}.`;
}

/** A countdown with a date of its own in the layout shows that one and no other. */
const countdownShown = (widgets: AnyWidget[]) =>
  widgets.some((w) => w.type === "countdown" && !w.date)
    ? undefined
    : 'Saved, but not drawn: the current layout has no "countdown" widget, or only one with a date of its own. See get_layout.';

/** Apply a change, redraw, and say when the frame will show it and whether the layout shows it at all. */
async function change(ctx: ToolContext, op: Op, warn?: (widgets: AnyWidget[]) => string | undefined | Promise<string | undefined>) {
  const { result } = await ctx.state.apply(op, today(ctx));
  const r = await ctx.refresh();
  const wake = nextWake(ctx);
  const hint = await warn?.((await layoutsInUse(ctx)).flatMap((l) => l.layout.rows.flatMap((row) => row.widgets)));
  return {
    ...result,
    frame: {
      imageChanged: r.changed,
      nextWake: wake.at,
      note: `Saved. The frame is e-paper and asleep between wakes; it shows this at its next wake, ${wake.local}.`,
      ...(hint ? { warning: hint } : {}),
    },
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
      "Read what is on the frame that agents control: notes, lists, the dinner plan and countdowns, plus today's date, the people on the board, the frames in use with the widgets on each, and when they wake next. Call this first.",
    input: none,
    readOnly: true,
    async run(_input, ctx) {
      const state = prune(await ctx.state.get(), today(ctx));
      const layouts = await layoutsInUse(ctx);
      return {
        today: today(ctx),
        timezone: ctx.config.timezone,
        people: ctx.config.people.map((p) => p.name),
        notes: state.notes,
        lists: state.lists,
        meals: state.meals,
        countdowns: state.countdowns,
        frames: layouts.map(({ layout, custom }) => ({
          frame: layout.frame,
          orientation: layout.orientation,
          layout: layout.name,
          custom,
          widgets: layout.rows.flatMap((r) => r.widgets.map((w) => w.type)),
        })),
        nextWake: nextWake(ctx).at,
        calendar:
          "Events and appointments come from the family's calendars. Add those with a calendar tool; use notes for short reminders.",
      };
    },
  }),
  tool({
    name: "add_note",
    description:
      "Put a short reminder on the frame. With person it is shown in bold in that person's row for today; without, it goes in the notes for everyone. Use until for notes that should disappear by themselves.",
    input: z
      .object({
        text: z.string().min(1).max(LIMITS.noteText).describe("The reminder, in the family's language. Keep it to a few words."),
        person: z.string().max(40).optional().describe("A name from get_board's people."),
        until: date.optional().describe("Last day to show the note (YYYY-MM-DD). Omit to keep it until removed."),
      })
      .strict(),
    readOnly: false,
    run: (input, ctx) =>
      change(ctx, { op: "add_note", text: input.text, person: person(input.person, ctx), until: input.until }, (w) =>
        w.some((x) => x.type === "notes" || x.type === "people")
          ? undefined
          : 'Saved, but the current layout has neither a "notes" nor a "people" widget, so notes are not drawn.',
      ),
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
      "Set dinner (or the school lunch, or whatever the family plans by day) for one or more dates. Other dates are left as they are; an empty text clears that date.",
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
    run: (input, ctx) => change(ctx, { op: "set_countdown", title: input.title, date: input.date }, countdownShown),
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
      "Read the layout file that decides what the frame shows and where, with the JSON Schema that describes every widget and option. Read this before set_layout.",
    input: whichBoard,
    readOnly: true,
    async run(input, ctx) {
      const state = await ctx.state.get();
      const resolved = resolveLayout(state.layouts, await boardFor(input, ctx));
      return {
        custom: resolved.custom,
        layout: resolved.layout,
        panel: { ...sizeOf(resolved.layout), colours: ["black", "white", "red", "yellow", "blue", "green"] },
        schema: layoutJsonSchema(),
      };
    },
  }),
  tool({
    name: "set_layout",
    description:
      'Replace the layout. The layout is validated and test-rendered first; if anything is wrong nothing changes and the problems are returned. Its "frame" and "orientation" say what it is for; the other layouts are left alone. Row heights must add up to the height get_layout gives as panel, for example 1600 px for the L in portrait and 1000 for the 7 (use one "fill" row).',
    input: z
      .object({ layout: z.record(z.string(), z.unknown()).describe("A layout object as described by get_layout's schema.") })
      .strict(),
    readOnly: false,
    async run(input, ctx) {
      const parsed = parseLayout(input.layout);
      if (!parsed.layout) throw new ToolError(`The layout is not valid: ${parsed.problems.join("; ")}`);
      const fit = place(parsed.layout).problems;
      if (fit.length > 0) throw new ToolError(`The layout does not fit the panel: ${fit.join("; ")}`);
      const broken = await ctx.tryLayout(input.layout);
      if (broken.length > 0) throw new ToolError(`The layout could not be drawn: ${broken.join("; ")}`);
      const { frame, orientation } = parsed.layout;
      const board: Board = { frame, orientation };
      return change(ctx, { op: "set_layout", board, layout: input.layout }, () => notInUse(board, ctx));
    },
  }),
  tool({
    name: "reset_layout",
    description: "Go back to the layout bundled with the frame's backend.",
    input: whichBoard,
    readOnly: false,
    async run(input, ctx) {
      const board = await boardFor(input, ctx);
      return change(ctx, { op: "reset_layout", board }, () => notInUse(board, ctx));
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
      return { imageChanged: r.changed, problems: r.problems, nextWake: nextWake(ctx).at };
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
  "This is a family's e-paper frame on the wall at home. It shows the weather, everyone's day and a few things to remember. " +
  "Call get_board first: it gives today's date, the people and what is already there. Keep texts short and in the family's language; the frame is read from across a room. " +
  "The frame wakes only a few times a day, so a change is visible at the next wake, not at once. Appointments belong in the family's calendar, not here.";
