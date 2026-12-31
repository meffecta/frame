import { z } from "zod";
import { english, type Message } from "../../languages/text";
import kitchen from "../../layouts/kitchen.json";
import minimal from "../../layouts/minimal.json";
import photoLayout from "../../layouts/photo.json";
import photoSmall from "../../layouts/photo-7.json";
import photoSmallLandscape from "../../layouts/photo-7-landscape.json";
import photoLandscape from "../../layouts/photo-landscape.json";
import today_ from "../../layouts/today.json";
import todayLandscape from "../../layouts/today-landscape.json";
import { checkLayout, type ToolContext, wakeAfter } from "../agent/tools";
import {
  BackgroundError,
  backgroundIds,
  backgroundOrigin,
  PhotoEdit,
  photoSource,
  photos,
  removePhoto,
  saveBackground,
  savePhoto,
} from "../backgrounds";
import type { Config } from "../config";
import type { Settings } from "../content";
import { sleepSecondsUntilNextWake } from "../device/schedule";
import { BOARDS, boardKey, type Way } from "../device/spec";
import type { Telemetry } from "../device/telemetry";
import { type Frame, FrameOptions, frameIn, frameName, framesOf, labelOf, Model, wakesOf } from "../frames";
import { type AnySource, readSettings, titleOf } from "../kit/source";
import type { Surface } from "../kit/widget";
import type { Local } from "../kit/words";
import { DEFAULT_LAYOUTS, type LibraryLayout, libraryOf } from "../layout/library";
import { type AnyWidget, type Layout, layoutJsonSchema, parseLayout } from "../layout/schema";
import { currentBoard, keysOf } from "../pipeline";
import { whatIsMissing } from "../render/draw";
import { LayoutId, Plan } from "../shows-schema";
import type { Op } from "../state/state";
import { getJson, type Store } from "../store";
import { localDateKey } from "../time";
import { msg, Told } from "../told";
import { allSources, fresh, widgets } from "../widgets/index";
import { backupOf, fromBackup } from "./backup";
import { ContentInput, type ContentView, contentToStore, contentView } from "./content";
import { findPlaces, PlacesError } from "./places";

/**
 * What the editor (editor/, served at /editor) talks to. Behind a login that
 * no frame has. A layout is checked the same way as one from an agent.
 */
export interface EditorContext extends ToolContext {
  store: Store;
  fetch: typeof fetch;
  /** The layout as a PNG, with today's data, as this frame would show it. With `photo`: transparent where the photo is to show. */
  preview(layout: unknown, photo: boolean, frame: string | undefined): Promise<Uint8Array>;
}

/** A widget as the editor knows it. All of it comes from the widget's own file. */
export interface ShelfItem {
  type: string;
  name: string;
  group: string;
  surface: Surface;
  row: { height: number; bleed: boolean };
  /** A new one, ready to put on the frame. */
  fresh: AnyWidget;
  /** Why it has nothing to show yet, if so. */
  missing?: string;
}

/** A frame as the editor knows it. */
export interface FrameView {
  /** The user name it logs in with. */
  name: string;
  label: string;
  model: Frame["model"];
  options: FrameOptions;
  /** Which layouts it shows, and when. */
  shows: Plan;
  /** How it stands now, and the id of the layout for now. */
  stands: Way;
  now: string;
  /** When it last fetched its image. Undefined: never. */
  lastCall?: string;
  batteryMv?: number;
  /** When it shows what is saved now, local time. */
  nextWake: string;
}

/** A setting of a data source, to be made into a form. */
export interface SourceForm {
  id: string;
  title: Local;
  /** JSON Schema of its settings. */
  schema: object;
}

export interface EditorState {
  /** The one that called last first. */
  frames: FrameView[];
  /** All there are, for all frames. */
  layouts: LibraryLayout[];
  content: ContentView;
  sources: SourceForm[];
  /** Ids, the newest first. */
  photos: string[];
  shelf: ShelfItem[];
  schema: object;
  /** Layouts to start from, each for one board: the bundled one first, then the examples. */
  presets: Layout[];
}

const Name = z.string().min(1).max(40);
const PreviewInput = z.object({ frame: Name.optional(), layout: z.unknown(), photo: z.boolean().default(false) }).strict();
const LayoutInput = z.object({ id: LayoutId.optional(), layout: z.record(z.string(), z.unknown()) }).strict();
const OldLayout = z.object({ id: LayoutId }).strict();
const ContentChange = z.object({ content: ContentInput, before: z.record(z.string(), z.unknown()) }).strict();
const NewFrame = z.object({ name: Name, model: Model }).strict();
const FrameChange = z.object({ name: Name, options: FrameOptions, shows: Plan, before: z.object({ shows: z.unknown() }) }).strict();
const PlaceSearch = z.object({ name: z.string().trim().min(2).max(80) }).strict();
const OldFrame = z.object({ name: Name }).strict();

/** What the editor is answered when something is refused. */
export interface Refusal {
  /** In English, for whoever reads the answer itself. */
  error: string;
  /** The same, for the editor to say in its own language. */
  said: Message[];
}
const fail = (why: string | Message | Message[], status = 422) => {
  const said = Array.isArray(why) ? why : [typeof why === "string" ? { text: why } : why];
  return Response.json({ error: said.map(english).join("; "), said } satisfies Refusal, { status });
};
const issues = (e: z.ZodError): Message[] =>
  e.issues
    .slice(0, 4)
    .map((i) => ({ text: "{where}: {what}", values: { where: i.path.slice(1).join(" ") || "input", what: { text: i.message } } }));

export async function handleEditor(request: Request, url: URL, ctx: EditorContext): Promise<Response> {
  const path = url.pathname.replace(/^\/editor\/api\//, "");
  const called = `${request.method} ${path}`;
  const photo = /^photos\/([0-9a-f]{24})$/.exec(path)?.[1];
  const background = /^backgrounds\/([0-9a-f]{24})$/.exec(path)?.[1];
  try {
    if (called === "GET state") return Response.json(await state(ctx));
    if (called === "POST preview") {
      const input = PreviewInput.safeParse(await body(request));
      if (!input.success) return fail("Expected { layout, photo, frame }", 400);
      const parsed = parseLayout(input.data.layout);
      if (!parsed.layout) return fail(parsed.problems.join("; "));
      const png = await ctx.preview(parsed.layout, input.data.photo, input.data.frame);
      return new Response(png as BodyInit, { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
    }
    if (called === "PUT layout") {
      const input = LayoutInput.safeParse(await body(request));
      if (!input.success) return fail("Expected { id, layout }", 400);
      await checkLayout(input.data.layout, ctx);
      const { result } = await ctx.state.apply({ op: "set_layout", ...input.data }, today(ctx));
      await ctx.refresh();
      return Response.json({ state: await state(ctx), id: result.id });
    }
    if (called === "DELETE layout") return await apply({ op: "remove_layout", ...OldLayout.parse(await body(request)) }, ctx);
    if (called === "PUT content") return await saveContent(await body(request), ctx);
    if (called === "GET export") {
      const name = `frame-${today(ctx)}.json`;
      return new Response(`${JSON.stringify(backupOf(await ctx.state.get()), null, 2)}\n`, {
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": `attachment; filename="${name}"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (called === "POST import") {
      const { content, lost } = fromBackup(await body(request), await ctx.state.get(), await backgroundIds(ctx.store));
      const bad = badSetting(content.settings);
      if (bad) return fail(bad);
      await ctx.state.apply({ op: "restore", content }, today(ctx));
      await ctx.refresh();
      return Response.json({ state: await state(ctx), lost });
    }
    if (called === "POST places") {
      const input = PlaceSearch.safeParse(await body(request));
      if (!input.success) return fail(msg("Write at least two letters of the name"), 400);
      return Response.json(await findPlaces(input.data.name, ctx.config.locale, ctx.fetch));
    }
    if (called === "PUT frames") return await saveFrame(await body(request), ctx);
    if (path === "frames") {
      const op = await frameOp(request.method, await body(request));
      return op ? await apply(op, ctx) : fail("Not found", 404);
    }

    if (called === "POST photos") {
      return Response.json({ id: await savePhoto(ctx.store, new Uint8Array(await request.arrayBuffer())) });
    }
    if (photo && request.method === "GET") {
      const source = await photoSource(ctx.store, photo);
      if (!source) return fail(msg("No such photo"), 404);
      return new Response(source as BodyInit, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
    }
    if (photo && request.method === "DELETE") {
      await removePhoto(ctx.store, photo, await backgroundsInUse(ctx));
      return Response.json(await state(ctx));
    }
    if (called === "POST backgrounds") return Response.json({ id: await addBackground(await request.formData(), ctx) });
    if (background && request.method === "GET") {
      const origin = await backgroundOrigin(ctx.store, background);
      return origin ? Response.json(origin) : fail(msg("No such photo"), 404);
    }
    return fail("Not found", 404);
  } catch (e) {
    if (e instanceof Told) return fail(e.said, e instanceof PlacesError ? 502 : 422);
    if (e instanceof z.ZodError) return fail(issues(e));
    if (e instanceof SyntaxError || e instanceof TypeError) return fail("The request could not be read", 400);
    throw e;
  }
}

const today = (ctx: EditorContext) => localDateKey(ctx.now, ctx.config.timezone);

/** Make a change, redraw what it touches, and say how things are now. */
async function apply(op: Op, ctx: EditorContext): Promise<Response> {
  await ctx.state.apply(op, today(ctx));
  await ctx.refresh();
  return Response.json(await state(ctx));
}

const CHANGED = msg("Someone else has changed this since you opened it. Reload the page to see it.");

/** Nothing is overwritten that the one who saves has not seen: agents write here too. */
async function saveContent(sent: unknown, ctx: EditorContext): Promise<Response> {
  const { content, before } = ContentChange.parse(sent);
  const stored = await ctx.state.get();
  const now = contentView(stored, today(ctx));
  for (const key of Object.keys(content) as (keyof ContentInput)[]) {
    if (canonical(before[key]) !== canonical(now[key])) {
      return fail(CHANGED, 409);
    }
  }
  const toStore = contentToStore(content, stored);
  const bad = toStore.settings && badSetting(toStore.settings);
  if (bad) return fail(bad);
  return apply({ op: "set_content", content: toStore }, ctx);
}

/** What it shows can have been changed by an agent since the page was opened. */
async function saveFrame(sent: unknown, ctx: EditorContext): Promise<Response> {
  const { name, options, shows, before } = FrameChange.parse(sent);
  const now = frameIn((await ctx.state.get()).frames, name)?.shows ?? {};
  if (canonical(before.shows) !== canonical(now)) return fail(CHANGED, 409);
  return apply({ op: "set_frame", frame: name, options, shows }, ctx);
}

/** A setting that its data source would not take. */
function badSetting({ sources }: Settings): Message | undefined {
  for (const source of allSources()) {
    for (const [key, schema] of Object.entries((source.settings ?? {}) as Record<string, z.ZodType>)) {
      const value = sources[source.id]?.[key];
      if (value && !schema.safeParse(value).success) return msg("{what} is not valid", { what: { text: titleOf(key, schema) } });
    }
  }
  return undefined;
}

/** The same text for the same content, in whatever order its keys come. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );

function frameOp(method: string, sent: unknown): Op | undefined {
  if (method === "POST") {
    const { name, model } = NewFrame.parse(sent);
    return { op: "add_frame", frame: frameName(name), model };
  }
  if (method === "DELETE") return { op: "remove_frame", frame: OldFrame.parse(sent).name };
  return undefined;
}

async function state(ctx: EditorContext): Promise<EditorState> {
  const stored = await ctx.state.get();
  const { config } = ctx;
  return {
    frames: await frameViews(ctx),
    layouts: libraryOf(stored.layouts),
    content: contentView(stored, today(ctx)),
    sources: allSources().flatMap((s) =>
      s.settings ? [{ id: s.id, title: s.name, schema: z.toJSONSchema(z.object(s.settings), { io: "input" }) }] : [],
    ),
    photos: await photos(ctx.store),
    shelf: widgets.map((w) => {
      const options = fresh(w) as AnyWidget;
      const { type, name, group, surface, row } = w;
      return { type, name, group, surface, row, fresh: options, missing: whatIsMissing(options, config, (r) => off(r.source, config)) };
    }),
    schema: layoutJsonSchema(),
    presets: [
      ...BOARDS.map((b) => DEFAULT_LAYOUTS[b.frame][b.orientation]),
      ...[today_, todayLandscape, photoLayout, photoLandscape, kitchen, minimal, photoSmall, photoSmallLandscape].flatMap(
        (l) => parseLayout(l).layout ?? [],
      ),
    ],
  };
}

async function frameViews(ctx: EditorContext): Promise<FrameView[]> {
  const { frames } = await ctx.state.get();
  const views = Object.entries(framesOf(frames)).map(async ([name, frame]): Promise<FrameView> => {
    const { model, shows, ...options } = frame;
    const telemetry = await getJson<Telemetry>(ctx.store, keysOf(name).telemetry);
    const { way, layout } = await currentBoard({ now: ctx.now, config: ctx.config, store: ctx.store, state: ctx.state, frame: name });
    const wake = sleepSecondsUntilNextWake(ctx.now, wakesOf(frame, way), ctx.config.timezone);
    return {
      name,
      label: labelOf(name, frame),
      model,
      options,
      shows,
      stands: way,
      now: layout,
      lastCall: telemetry?.receivedAt,
      batteryMv: telemetry?.batteryMv,
      nextWake: wakeAfter(ctx.now, wake, ctx.config.timezone).local,
    };
  });
  return (await Promise.all(views)).sort((a, b) => (b.lastCall ?? "").localeCompare(a.lastCall ?? ""));
}

const backgroundsInUse = async (ctx: EditorContext) => libraryOf((await ctx.state.get()).layouts).map(({ layout }) => layout.background);

function off(source: AnySource, config: Config): string | undefined {
  const r = readSettings(source, config);
  return "missing" in r ? r.missing : undefined;
}

async function addBackground(form: FormData, ctx: EditorContext): Promise<string> {
  const pixels = form.get("pixels") as unknown;
  if (!(pixels instanceof Blob)) throw new BackgroundError('Missing "pixels"');
  const edit = PhotoEdit.safeParse(JSON.parse(String(form.get("edit"))));
  if (!edit.success) throw new BackgroundError("The crop is not valid");
  const board = BOARDS.find((b) => boardKey(b) === form.get("board"));
  if (!board) throw new BackgroundError(`Expected a board: ${BOARDS.map(boardKey).join(", ")}`);
  const made = { pixels: new Uint8Array(await pixels.arrayBuffer()), photo: String(form.get("photo")), edit: edit.data, board };
  return saveBackground(ctx.store, made, await backgroundsInUse(ctx));
}

async function body(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
