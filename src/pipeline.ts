import { backgroundPixels } from "./backgrounds";
import type { Config } from "./config";
import { encodeBmp4 } from "./device/bmp";
import { orientationOf, toPanel } from "./device/orientation";
import { type Board, Color, FRAMES, type FrameModel, PANELS, pixelsOf } from "./device/spec";
import { frameOf, type Telemetry } from "./device/telemetry";
import { sha256 } from "./hash";
import { say } from "./kit/words";
import { resolveLayout } from "./layout/default";
import { place } from "./layout/engine";
import { parseLayout } from "./layout/schema";
import { buildContext } from "./render/context";
import { drawBoard } from "./render/dashboard";
import { requestsOf } from "./render/draw";
import { areas, fillOpen } from "./render/ground";
import { strings } from "./render/i18n";
import { type Ground, type RenderAssets, rasterize } from "./render/renderer";
import { type Answers, collect, type SourceState } from "./sources/collect";

import { type BoardState, emptyState, type StateStore } from "./state/state";
import { getJson, putJson, type Store } from "./store";
import { localParts } from "./time";

/** Where things about one frame are kept. */
export function keysOf(frame: FrameModel) {
  const of = (key: string) => (frame === "L" ? key : `${key}:${frame}`);
  return {
    image: of("frame:bmp"),
    status: of("frame:status"),
    telemetry: of("device:telemetry"),
    settingsRead: of("device:settings"),
  };
}

export interface FrameMeta {
  etag: string;
  /** Which way up the board in the image is. */
  orientation: Board["orientation"];
  renderedAt: string;
}

export interface RenderStatus extends FrameMeta {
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
  /** Name of the layout drawn, and whether it was set through the API. */
  layout?: { name?: string; custom: boolean };
}

export interface PipelineContext {
  config: Config;
  now: Date;
  store: Store;
  /** Which frame it is for. Omitted: the one that called last. */
  frame?: FrameModel;
  fetch: typeof fetch;
  assets: RenderAssets;
  /** What agents have put on the board. Omitted: nothing. */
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

/**
 * The frames that use this deployment, the one that called last first. A
 * household can have one of each. Before any has called: the L.
 */
export async function framesInUse({ store, now }: Pick<PipelineContext, "store" | "now">): Promise<FrameModel[]> {
  const calls = await Promise.all(FRAMES.map((f) => getJson<Telemetry>(store, keysOf(f).telemetry)));
  const seen = calls.flatMap((t) => (t ? [{ frame: frameOf(t), at: Date.parse(t.receivedAt) }] : [])).sort((a, b) => b.at - a.at);
  return seen.length > 0 ? seen.filter((s, i) => i === 0 || now.getTime() - s.at < GONE_MS).map((s) => s.frame) : ["L"];
}

/**
 * The frame and which way up it stands: what it said the last time it asked
 * for the image, or as the image already is when it did not say.
 */
export async function currentBoard(ctx: Pick<PipelineContext, "config" | "store" | "now" | "frame">): Promise<Board> {
  const { config, store } = ctx;
  const frame = ctx.frame ?? (await framesInUse(ctx))[0];
  // The frame has been told not to turn, so it is not to turn from here either.
  if (config.frameSettings.autoRotation === false) return { frame, orientation: "portrait" };
  const said = orientationOf((await getJson<Telemetry>(store, keysOf(frame).telemetry))?.orientation);
  return { frame, orientation: said ?? (await getJson<RenderStatus>(store, keysOf(frame).status))?.orientation ?? "portrait" };
}

/** Every frame in use and how it stands, the one that called last first. */
export async function boardsInUse(ctx: Pick<PipelineContext, "config" | "store" | "now">): Promise<Board[]> {
  return Promise.all((await framesInUse(ctx)).map((frame) => currentBoard({ ...ctx, frame })));
}

async function chooseLayout(ctx: PipelineContext, layouts: BoardState["layouts"], wanted: unknown) {
  if (wanted === undefined) return resolveLayout(layouts, await currentBoard(ctx));
  const { layout, problems } = parseLayout(wanted);
  return layout
    ? { layout, custom: true, problems: [] }
    : { ...resolveLayout({}, { frame: ctx.frame ?? "L", orientation: "portrait" }), problems };
}

/** Load what the layout needs and lay the board out as SVG. This is the cheap part of a render. */
async function compose(ctx: PipelineContext, options: RenderOptions = {}) {
  const { config, now } = ctx;
  const t = strings(config.locale);
  const state = (await ctx.state?.get()) ?? emptyState();
  const resolved = await chooseLayout(ctx, state.layouts, options.layout);
  const { layout } = resolved;
  const { background, frame, orientation } = layout;
  const board: Board = { frame, orientation };
  const [telemetry, answers, photo] = await Promise.all([
    getJson<Telemetry>(ctx.store, keysOf(frame).telemetry),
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
    /** Identifies what is behind the widgets. */
    behind: JSON.stringify([ground, photo ? background : null]),
    sources: Object.fromEntries([...answers].map(([key, a]) => [key, a.status])),
    layout: { name: layout.name, custom: resolved.custom },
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
    } else if (s.state === "off") out.push(`${name}: ${s.reason}`);
    if (data !== undefined) out.push(...(source.warnings?.(data) ?? []));
  }
  out.push(...config.problems);
  return out;
}
