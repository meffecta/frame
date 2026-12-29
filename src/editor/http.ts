import { z } from "zod";
import kitchen from "../../layouts/kitchen.json";
import minimal from "../../layouts/minimal.json";
import photo from "../../layouts/photo.json";
import photoLandscape from "../../layouts/photo-landscape.json";
import today from "../../layouts/today.json";
import todayLandscape from "../../layouts/today-landscape.json";
import { callTool, type ToolContext } from "../agent/tools";
import { BackgroundError, backgroundEdit, backgroundSource, PhotoEdit, saveBackground } from "../backgrounds";
import type { Config } from "../config";
import { sleepSecondsUntilNextWake } from "../device/schedule";
import { ORIENTATIONS, type Orientation } from "../device/spec";
import { type AnySource, readSettings } from "../kit/source";
import { DEFAULT_LAYOUTS, resolveLayout } from "../layout/default";
import { type AnyWidget, type Layout, layoutJsonSchema, parseLayout } from "../layout/schema";
import { whatIsMissing } from "../render/draw";
import type { Store } from "../store";
import { localParts } from "../time";
import { fresh, widgets } from "../widgets/index";

/**
 * What the layout editor (editor/, served at /editor) talks to. Behind the
 * frame's own login. Saving goes through the same tools agents use, so a
 * layout is checked in one place.
 */
export interface EditorContext extends ToolContext {
  store: Store;
  /** The layout as a PNG, with today's data. With `photo`: transparent where the photo is to show. */
  preview(layout: unknown, photo: boolean): Promise<Uint8Array>;
}

/** A widget as the editor knows it. All of it comes from the widget's own file. */
export interface ShelfItem {
  type: string;
  name: string;
  group: string;
  surface: "paper" | "filled" | "clear";
  row: { height: number; bleed: boolean };
  /** A new one, ready to put on the frame. */
  fresh: AnyWidget;
  /** Why it has nothing to show yet, if so. */
  missing?: string;
}

export interface EditorState {
  /** Which way up the frame stands now. */
  orientation: Orientation;
  layouts: Record<Orientation, Layout>;
  shelf: ShelfItem[];
  schema: object;
  /** Layouts to start from: the bundled one first, then the examples. */
  presets: Layout[];
  /** When the frame shows what is saved now, local time. */
  nextWake: string;
}

const PreviewInput = z.object({ layout: z.unknown(), photo: z.boolean().default(false) }).strict();
const LayoutInput = z.object({ layout: z.record(z.string(), z.unknown()) }).strict();

const fail = (error: string, status = 422) => Response.json({ error }, { status });

export async function handleEditor(request: Request, url: URL, ctx: EditorContext): Promise<Response> {
  const path = url.pathname.replace(/^\/editor\/api\//, "");
  const asked = /^backgrounds\/([0-9a-f]{24})(\/photo\.jpg)?$/.exec(path);

  if (request.method === "GET" && path === "state") return Response.json(await state(ctx));

  if (request.method === "POST" && path === "preview") {
    const input = PreviewInput.safeParse(await body(request));
    if (!input.success) return fail("Expected { layout, photo }", 400);
    const parsed = parseLayout(input.data.layout);
    if (!parsed.layout) return fail(parsed.problems.join("; "));
    const png = await ctx.preview(parsed.layout, input.data.photo);
    return new Response(png as BodyInit, { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  }

  if (request.method === "PUT" && path === "layout") {
    const input = LayoutInput.safeParse(await body(request));
    if (!input.success) return fail("Expected { layout }", 400);
    const r = await callTool("set_layout", input.data, ctx);
    return r.ok ? Response.json(await state(ctx)) : fail(r.error);
  }

  if (request.method === "POST" && path === "backgrounds") return addBackground(request, ctx);
  if (request.method === "GET" && asked) {
    const [, id, jpeg] = asked;
    if (!jpeg) {
      const edit = await backgroundEdit(ctx.store, id);
      return edit ? Response.json({ edit }) : fail("No such photo", 404);
    }
    const source = await backgroundSource(ctx.store, id);
    if (!source) return fail("No such photo", 404);
    return new Response(source as BodyInit, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
  }
  return fail("Not found", 404);
}

async function state(ctx: EditorContext): Promise<EditorState> {
  const { layouts } = await ctx.state.get();
  const { config } = ctx;
  const wake = new Date(ctx.now.getTime() + sleepSecondsUntilNextWake(ctx.now, config.wakeTimes, config.timezone) * 1000 + 30_000);
  const p = localParts(wake, config.timezone);
  return {
    orientation: await ctx.orientation(),
    layouts: { portrait: resolveLayout(layouts, "portrait").layout, landscape: resolveLayout(layouts, "landscape").layout },
    shelf: widgets.map((w) => {
      const options = fresh(w) as AnyWidget;
      const { type, name, group, surface, row } = w;
      return { type, name, group, surface, row, fresh: options, missing: whatIsMissing(options, config, (r) => off(r.source, config)) };
    }),
    schema: layoutJsonSchema(),
    presets: [
      ...ORIENTATIONS.map((o) => DEFAULT_LAYOUTS[o]),
      ...[today, todayLandscape, photo, photoLandscape, kitchen, minimal].flatMap((l) => parseLayout(l).layout ?? []),
    ],
    nextWake: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
  };
}

function off(source: AnySource, config: Config): string | undefined {
  const r = readSettings(source, config);
  return "missing" in r ? r.missing : undefined;
}

async function addBackground(request: Request, ctx: EditorContext): Promise<Response> {
  try {
    const form = await request.formData();
    const bytes = async (name: string) => {
      const part = form.get(name) as unknown;
      if (!(part instanceof Blob)) throw new BackgroundError(`Missing "${name}"`);
      return new Uint8Array(await part.arrayBuffer());
    };
    const edit = PhotoEdit.safeParse(JSON.parse(String(form.get("edit"))));
    if (!edit.success) throw new BackgroundError("The crop is not valid");
    const orientation = ORIENTATIONS.find((o) => o === form.get("orientation"));
    if (!orientation) throw new BackgroundError("Expected portrait or landscape");
    const { layouts } = await ctx.state.get();
    const photo = { pixels: await bytes("pixels"), source: await bytes("source"), edit: edit.data, orientation };
    const id = await saveBackground(
      ctx.store,
      photo,
      ORIENTATIONS.map((o) => resolveLayout(layouts, o).layout.background),
    );
    return Response.json({ id });
  } catch (e) {
    if (e instanceof BackgroundError) return fail(e.message);
    if (e instanceof SyntaxError || e instanceof TypeError) return fail("Expected a form with pixels, source and edit", 400);
    throw e;
  }
}

async function body(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
