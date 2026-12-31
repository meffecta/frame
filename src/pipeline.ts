import { backgroundPixels } from "./backgrounds";
import { type Config, withFrame } from "./config";
import { encodeBmp4 } from "./device/bmp";
import { toPanel, wayOf } from "./device/orientation";
import { wakeWindow } from "./device/schedule";
import { type Board, boardKey, Color, orientationOf, PANELS, pixelsOf, type Way } from "./device/spec";
import { modelOf, type Telemetry } from "./device/telemetry";
import { FIRST, type Frame, type Frames, frameIn, frameName, framesOf, nameFor, newFrame, wakesOf } from "./frames";
import { sha256 } from "./hash";
import { say } from "./kit/words";
import { place } from "./layout/engine";
import { type Layouts, resolveLayout } from "./layout/library";
import { parseLayout } from "./layout/schema";
import { buildContext } from "./render/context";
import { drawBoard } from "./render/dashboard";
import { requestsOf } from "./render/draw";
import { areas, fillOpen } from "./render/ground";
import { sharedText, strings } from "./render/i18n";
import { type Ground, type RenderAssets, rasterize } from "./render/renderer";
import { layoutAt, showsOf } from "./shows";
import { type Answers, collect, type SourceState } from "./sources/collect";
import { emptyState, type StateStore } from "./state/state";
import { getJson, putJson, type Store } from "./store";
import { localParts } from "./time";

/** Where things about one frame are kept, by its name. */
export const keysOf = (name: string) => ({
  image: `frame:${name}:image`,
  status: `frame:${name}:status`,
  telemetry: `frame:${name}:telemetry`,
  settingsRead: `frame:${name}:settings`,
});

export interface FrameMeta {
  etag: string;
  /** Which way up the board in the image is. */
  orientation: Board["orientation"];
  renderedAt: string;
}

export interface RenderStatus extends FrameMeta {
  /** How the frame stood. */
  way: Way;
  renderMs: number;
  /** The image differs from the one before. */
  changed: boolean;
  /** Pixels were drawn. False: nothing on the board had changed, so there was no need. */
  drawn: boolean;
  /** Identifies what the stored image was drawn from. */
  drawnFrom: string;
  /** What the widgets asked for, and how that went. */
  sources: Record<string, SourceState>;
  problems: string[];
  /** The layout drawn, and whether it is another than the bundled one. */
  layout: { id: string; name?: string; custom: boolean };
}

export interface PipelineContext {
  config: Config;
  now: Date;
  store: Store;
  /** Name of the frame it is for. Omitted: the one that called last. */
  frame?: string;
  fetch: typeof fetch;
  assets: RenderAssets;
  /** What has been put on the board, and the frames. Omitted: nothing, and one frame. */
  state?: StateStore;
  /** Which version of the code is running. A new one draws again even when the board has not changed. */
  build?: string;
  /** See CollectContext. */
  reuseMs?: number;
}

export interface RenderOptions {
  /** Draw this layout instead of the stored or bundled one, the way up it is made for. */
  layout?: unknown;
  /** Leave the photo's pixels OPEN or VEIL: the editor has the photo and puts it behind the picture itself. */
  open?: boolean;
}

/** A frame that has not called for this long is not drawn for any more. */
const GONE_MS = 30 * 86_400_000;

/** A frame, how it stands, and the id of the layout it is to show. */
export interface Standing extends Board {
  name: string;
  way: Way;
  layout: string;
}
type Lookup = Pick<PipelineContext, "store" | "now" | "state" | "frame">;
type Clock = Lookup & { config: Pick<Config, "timezone"> };

const allFrames = async ({ state }: Pick<PipelineContext, "state">): Promise<Frames> => framesOf((await state?.get())?.frames ?? {});
const telemetryOf = ({ store }: Pick<PipelineContext, "store">, name: string) => getJson<Telemetry>(store, keysOf(name).telemetry);

/** Names of the frames that call, the one that called last first. Before any has called: the first there is. */
export async function framesInUse(ctx: Lookup): Promise<string[]> {
  const names = Object.keys(await allFrames(ctx));
  const calls = await Promise.all(names.map(async (name) => ({ name, at: Date.parse((await telemetryOf(ctx, name))?.receivedAt ?? "") })));
  const seen = calls.filter((c) => !Number.isNaN(c.at)).sort((a, b) => b.at - a.at);
  return seen.length > 0 ? seen.filter((s, i) => i === 0 || ctx.now.getTime() - s.at < GONE_MS).map((s) => s.name) : [names[0]];
}

/**
 * The name of the frame that is calling. One that calls for the first time is
 * added; if none has called before, it takes over what has been arranged so far.
 */
export async function identify(ctx: Lookup & { state: StateStore }, user: string, telemetry: Telemetry): Promise<string> {
  const { frames } = await ctx.state.get();
  const model = modelOf(telemetry);
  const wanted = frameName(user);
  const names = Object.keys(framesOf(frames));
  const waiting = names.length === 1 && names[0] === FIRST && !(await telemetryOf(ctx, FIRST));
  const name = waiting ? wanted : nameFor(frames, wanted, model);
  if (frameIn(frames, name)?.model === model) return name;
  await ctx.state.apply(
    { op: "add_frame", frame: name, model, ...(waiting ? { replaces: FIRST } : {}) },
    ctx.now.toISOString().slice(0, 10),
  );
  return name;
}

/**
 * Which layout is for now, or for the wake that is coming up: the picture for
 * 17:00 is drawn some minutes before, and is to be the one for the evening.
 */
function layoutNow({ now, config }: Pick<Clock, "now" | "config">, frame: Frame, way: Way): string {
  const { start } = wakeWindow(now, wakesOf(frame, way), config.timezone);
  const { hour, minute, weekday } = localParts(start > now ? start : now, config.timezone);
  return layoutAt(showsOf(frame, way), weekday || 7, hour * 60 + minute);
}

/**
 * The frame and which way up it stands: what it said the last time it asked
 * for the image, or as it was drawn for when it did not say.
 */
export async function currentBoard(ctx: Clock): Promise<Standing> {
  const name = ctx.frame ?? (await framesInUse(ctx))[0];
  const frame = frameIn(await allFrames(ctx), name) ?? newFrame("L");
  const said = wayOf((await telemetryOf(ctx, name))?.orientation);
  const drawn = (await getJson<RenderStatus>(ctx.store, keysOf(name).status))?.way;
  // When the frame has been told not to turn, it is not to turn from here either.
  const way = frame.autoRotation === false ? "portrait" : (said ?? drawn ?? "portrait");
  return { name, frame: frame.model, orientation: orientationOf(way), way, layout: layoutNow(ctx, frame, way) };
}

/** Every frame in use and how it stands, the one that called last first. */
export async function boardsInUse(ctx: Clock): Promise<Standing[]> {
  return Promise.all((await framesInUse(ctx)).map((frame) => currentBoard({ ...ctx, frame })));
}

function chooseLayout(standing: Standing, layouts: Layouts, wanted: unknown) {
  if (wanted === undefined) return resolveLayout(layouts, standing, standing.layout);
  const { layout, problems } = parseLayout(wanted);
  return layout ? { id: "", layout, custom: true, problems: [] } : { ...resolveLayout({}, standing, boardKey(standing)), problems };
}

/** Load what the layout needs and lay the board out as SVG. This is the cheap part of a render. */
async function compose(ctx: PipelineContext, options: RenderOptions = {}) {
  const { now } = ctx;
  const state = (await ctx.state?.get()) ?? emptyState();
  const standing = await currentBoard(ctx);
  const own = frameIn(framesOf(state.frames), standing.name) ?? newFrame(standing.frame);
  const config = withFrame(ctx.config, own, standing.way);
  const t = strings(config.locale);
  const resolved = chooseLayout(standing, state.layouts, options.layout);
  const { layout } = resolved;
  const { background, frame, orientation } = layout;
  const board: Board = { frame, orientation };
  const [telemetry, answers, photo] = await Promise.all([
    telemetryOf(ctx, standing.name),
    collect(requestsOf(layout, config), ctx),
    background && !options.open ? backgroundPixels(ctx.store, background, board) : undefined,
  ]);
  const placement = place(layout);
  const layoutProblems = [...resolved.problems, ...placement.problems];
  if (background && !options.open && !photo) layoutProblems.push("the background photo is missing");
  const open = options.open || photo !== undefined;
  const ground: Ground = { size: pixelsOf(board), photo: open, areas: areas(layout, placement.placed, open), cover: layout.boxes };

  const lowBattery =
    telemetry?.batteryMv !== undefined && !telemetry.usb && telemetry.batteryMv > 0 && telemetry.batteryMv < config.lowBatteryMv;
  const volts = new Intl.NumberFormat(config.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const notices = [
    ...(lowBattery ? [{ text: `${t.lowBattery} (${volts.format(telemetry!.batteryMv! / 1000)} V)`, color: Color.red }] : []),
    ...[...buildNotices(answers, config), ...layoutProblems.map((p) => `${t.layoutProblem}: ${p}`)].map((text) => ({ text })),
  ];
  const { svg, broken } = await drawBoard({
    ctx: buildContext({ now, config, layout, state }),
    answers,
    notices,
    photo: open,
    assets: ctx.assets,
  });
  return {
    svg,
    ground,
    photo,
    board,
    standing,
    /** Identifies what is behind the widgets. */
    behind: JSON.stringify([ground, photo ? background : null]),
    sources: Object.fromEntries([...answers].map(([key, a]) => [key, a.status])),
    layout: { id: resolved.id, name: layout.name, custom: resolved.custom },
    layoutProblems: [...layoutProblems, ...broken],
  };
}

/** Turn the SVG into the image the frame takes. This is the expensive part. */
async function draw({ svg, ground, photo, board }: Awaited<ReturnType<typeof compose>>, assets: RenderAssets) {
  const codes = fillOpen(await rasterize(svg, assets, ground), ground, photo);
  const raster = pixelsOf({ ...board, orientation: PANELS[board.frame].raster });
  const bmp = encodeBmp4(toPanel(codes, board), raster.width, raster.height);
  return { codes, ...ground.size, bmp, etag: `"${await sha256(bmp)}"` };
}

/** Load the data and draw the board. `codes` is the board as it is read, `bmp` what the frame gets. Stores nothing but caches. */
export async function renderDashboard(ctx: PipelineContext, options: RenderOptions = {}) {
  const started = Date.now();
  const composed = await compose(ctx, options);
  const { svg, board, sources, layout, layoutProblems } = composed;
  return { svg, ...board, ...(await draw(composed, ctx.assets)), sources, layout, layoutProblems, renderMs: Date.now() - started };
}

/** A layout that is being edited, in panel codes. With `photo`, OPEN and VEIL where it is to show. */
export async function previewLayout(ctx: PipelineContext, layout: unknown, photo: boolean) {
  const { svg, ground } = await compose(ctx, { layout, open: photo });
  return { codes: await rasterize(svg, ctx.assets, ground), ...ground.size, cover: ground.cover };
}

/**
 * Bring the stored image up to date. The SVG and what is behind it say
 * everything about the picture, so when they are the same as last time the
 * stored image already is the right one and no pixels are drawn. `force` draws regardless.
 */
export async function refresh(ctx: PipelineContext, options: { force?: boolean } = {}): Promise<RenderStatus> {
  const started = Date.now();
  const frame = ctx.frame ?? (await framesInUse(ctx))[0];
  const KEYS = keysOf(frame);
  const board = await compose({ ...ctx, frame });
  const previous = await getJson<RenderStatus>(ctx.store, KEYS.status);
  const drawnFrom = await sha256(new TextEncoder().encode(`${ctx.build ?? ""}\n${board.behind}\n${board.svg}`));

  const drawn = options.force || previous?.drawnFrom !== drawnFrom ? await draw(board, ctx.assets) : undefined;
  const etag = drawn?.etag ?? previous!.etag;
  const changed = previous?.etag !== etag;
  const renderedAt = changed || !previous ? ctx.now.toISOString() : previous.renderedAt;
  const { orientation } = board.board;
  if (drawn) {
    await ctx.store.put(KEYS.image, drawn.bmp, { metadata: { etag, renderedAt, orientation } satisfies FrameMeta });
  }
  const status: RenderStatus = {
    etag,
    renderedAt,
    orientation,
    way: board.standing.way,
    renderMs: Date.now() - started,
    changed,
    drawn: drawn !== undefined,
    drawnFrom,
    sources: board.sources,
    problems: [...ctx.config.problems, ...board.layoutProblems.map((p) => `layout: ${p}`)],
    layout: board.layout,
  };
  await putJson(ctx.store, KEYS.status, { ...status, checkedAt: ctx.now.toISOString() });
  return status;
}

function buildNotices(answers: Answers, config: Config): string[] {
  const t = strings(config.locale);
  const out: string[] = [];
  for (const { source, status: s, data } of answers.values()) {
    if (source.quiet) continue;
    const name = say(source.name, config.locale);
    if (s.state === "failed") out.push(`${name} ${t.unavailable}`);
    else if (s.state === "stale") {
      const p = localParts(new Date(s.loadedAt), config.timezone);
      out.push(`${name}: ${t.stale} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`);
    } else if (s.state === "off") out.push(`${name}: ${sharedText(s.reason, t)}`);
    if (data !== undefined) out.push(...(source.warnings?.(data) ?? []));
  }
  out.push(...config.problems);
  return out;
}
