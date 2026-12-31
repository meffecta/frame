import { diffuse, PIGMENTS } from "../device/diffuse";
import { nearest } from "../device/quantize";
import { type Board, Code, OPEN, PANEL_RGB, PANELS, pixelsOf, type Size, sizeOf, VEIL } from "../device/spec";
import type { Rect } from "../layout/engine";
import type { AnyWidget, Layout } from "../layout/schema";
import { widgetFor } from "../widgets/index";

/**
 * What is behind the widgets. Widgets draw black on white and know nothing
 * about it: which of them get a box, stand on the photo or have white text is
 * settled here, on the pixels.
 */
export interface Area {
  rect: Rect;
  /** "box": a field of paper. "open": straight on the photo, text outlined. "own": the widget fills its box itself. */
  kind: "box" | "open" | "own";
  ink: "black" | "white";
  /** The photo shows through the box. */
  veil?: boolean;
}

/** The outline that keeps text readable on a photo, in pixels. */
const OUTLINE = 4;
/** Kept free for the line of problems at the bottom of the image. */
const FOOTER = 46;

function kindOf(w: AnyWidget): Area["kind"] {
  const { surface } = widgetFor(w.type);
  return surface === "filled" ? "own" : surface === "sheet" || (surface === "paper" && w.box) ? "box" : "open";
}
/** Always on solid paper. */
const isSheet = (w: AnyWidget) => widgetFor(w.type).surface === "sheet";

/**
 * One area per widget, in panel pixels and in the order of the rows. Boxes grow into the gaps
 * around them so that neighbours join up: half way to another widget, all the
 * way to one that fills its own box.
 */
export function areas(layout: Layout, placed: { widget: AnyWidget; rect: Rect }[], photo: boolean): Area[] {
  const { gap, margin, rows, boxes } = layout;
  const { width, height } = sizeOf(layout);
  const half = Math.floor(gap / 2);
  let n = 0;
  const grid = rows.map((r) => r.widgets.map(() => placed[n++]));
  const rowKind = (r: number) => (grid[r]?.every((p) => kindOf(p.widget) === "own") ? "own" : grid[r] ? "other" : "edge");

  const list = grid.flatMap((row, r) =>
    row.map(({ widget, rect }, i): Area => {
      const ink = widget.ink ?? "black";
      // White text needs something to stand on when there is no photo.
      const wanted = kindOf(widget);
      const kind = !photo && ink === "white" ? "box" : photo && wanted === "box" && boxes === 0 && !isSheet(widget) ? "open" : wanted;
      if (kind !== "box") return { rect, kind, ink };
      const side = Math.min(half, margin);
      const toward = (k: string, last: boolean) => (k === "own" ? gap : last ? gap - half : half);
      const above = rowKind(r - 1);
      const below = rowKind(r + 1);
      const left = i === 0 ? side : toward(kindOf(row[i - 1].widget), false);
      const right = i === row.length - 1 ? side : toward(kindOf(row[i + 1].widget), true);
      const top = above === "edge" ? Math.min(half, rect.y) : toward(above, false);
      const bottom = below === "edge" ? Math.max(0, Math.min(half, margin - FOOTER)) : toward(below, true);
      const x = Math.max(0, rect.x - left);
      const y = Math.max(0, rect.y - top);
      return {
        rect: { x, y, w: Math.min(width, rect.x + rect.w + right) - x, h: Math.min(height, rect.y + rect.h + bottom) - y },
        kind,
        ink,
        ...(photo && boxes < 100 && !isSheet(widget) ? { veil: true } : {}),
      };
    }),
  );
  return list.map((a) => ({ ...a, rect: onPanel(a.rect, layout) }));
}

/** Layout pixels to panel pixels. Boxes that meet keep meeting: it is the edges that are rounded. */
function onPanel({ x, y, w, h }: Rect, board: Board): Rect {
  const { scale } = PANELS[board.frame];
  const size = pixelsOf(board);
  const [left, top] = [Math.round(x * scale), Math.round(y * scale)];
  return {
    x: left,
    y: top,
    w: Math.min(size.width, Math.round((x + w) * scale)) - left,
    h: Math.min(size.height, Math.round((y + h) * scale)) - top,
  };
}

const swap = (code: number) => (code === Code.black ? Code.white : code === Code.white ? Code.black : code);

function each({ x, y, w, h }: Rect, { width, height }: Size, fn: (p: number) => void): void {
  for (let row = Math.max(0, y); row < Math.min(height, y + h); row++) {
    for (let p = row * width + Math.max(0, x), end = row * width + Math.min(width, x + w); p < end; p++) fn(p);
  }
}

/** Turn black into white and back where the text is to be white. For a board without a photo. */
export function invert(codes: Uint8Array, list: Area[], size: Size): void {
  for (const a of list) if (a.kind === "box" && a.ink === "white") each(a.rect, size, (p) => (codes[p] = swap(codes[p])));
}

/**
 * Panel codes for a board drawn on nothing (premultiplied RGBA, as resvg
 * gives it), with OPEN wherever the photo is to show, and VEIL where it is to
 * show through a box.
 */
export function quantizeOpen(rgba: Uint8Array, list: Area[], size: Size): Uint8Array {
  const codes = new Uint8Array(size.width * size.height);
  for (let p = 0, i = 0; p < codes.length; p++, i += 4) {
    const a = rgba[i + 3];
    codes[p] = a < 128 ? OPEN : nearest((rgba[i] * 255) / a, (rgba[i + 1] * 255) / a, (rgba[i + 2] * 255) / a);
  }
  for (const { rect, kind, ink, veil } of list) {
    if (kind === "box" && !veil) {
      each(rect, size, (p) => {
        const i = p * 4;
        const rest = 255 - rgba[i + 3];
        const code = nearest(rgba[i] + rest, rgba[i + 1] + rest, rgba[i + 2] + rest);
        codes[p] = ink === "white" ? swap(code) : code;
      });
    } else if (kind !== "own") {
      const paper = ink === "white" ? Code.black : Code.white;
      if (ink === "white") each(rect, size, (p) => (codes[p] = swap(codes[p])));
      outline(codes, rect, size, paper);
      if (veil) each(rect, size, (p) => (codes[p] = codes[p] !== OPEN ? codes[p] : ink === "white" ? VEIL.black : VEIL.white));
    }
  }
  return codes;
}

/** Surround everything drawn in `rect` with a rim of `color`, so text can be read on any photo. */
function outline(codes: Uint8Array, rect: Rect, { width, height }: Size, color: number): void {
  const x0 = Math.max(0, rect.x - OUTLINE);
  const y0 = Math.max(0, rect.y - OUTLINE);
  const w = Math.min(width, rect.x + rect.w + OUTLINE) - x0;
  const h = Math.min(height, rect.y + rect.h + OUTLINE) - y0;
  if (w <= 0 || h <= 0) return;
  // Spread sideways, then up and down: each pass is one step per pixel.
  const near = new Uint8Array(w * h);
  const inside = (x: number, y: number) =>
    x + x0 >= rect.x &&
    x + x0 < rect.x + rect.w &&
    y + y0 >= rect.y &&
    y + y0 < rect.y + rect.h &&
    codes[(y + y0) * width + x + x0] !== OPEN;
  for (let y = 0; y < h; y++) {
    let last = Number.NEGATIVE_INFINITY;
    for (let x = 0; x < w; x++) {
      if (inside(x, y)) last = x;
      if (x - last <= OUTLINE) near[y * w + x] = 1;
    }
    last = Number.POSITIVE_INFINITY;
    for (let x = w - 1; x >= 0; x--) {
      if (inside(x, y)) last = x;
      if (last - x <= OUTLINE) near[y * w + x] = 1;
    }
  }
  for (let x = 0; x < w; x++) {
    let above = Number.NEGATIVE_INFINITY;
    let below = -1;
    for (let y = 0; y < h; y++) {
      if (near[y * w + x]) above = y;
      if (below < y) {
        below = y;
        while (below < h && !near[below * w + x]) below++;
      }
      const p = (y + y0) * width + x + x0;
      if (codes[p] === OPEN && (y - above <= OUTLINE || (below < h && below - y <= OUTLINE))) codes[p] = color;
    }
  }
}

/**
 * Put the photo (two pixels to a byte, as in the BMP) where the board is
 * open. Without one: white. The panel has no see-through paper, so where there
 * is to be some, photo and paper are blended and made into dots again.
 */
export function fillOpen(codes: Uint8Array, { size, cover }: { size: Size; cover: number }, photo?: Uint8Array): Uint8Array {
  const at = (p: number) => (photo ? (p & 1 ? photo[p >> 1] & 0x0f : photo[p >> 1] >> 4) : Code.white);
  const out = codes.slice();
  let veiled = false;
  for (let p = 0; p < out.length; p++) {
    if (out[p] === OPEN) out[p] = at(p);
    else if (out[p] === VEIL.white || out[p] === VEIL.black) veiled = true;
  }
  if (!veiled) return out;
  const pigment: (readonly number[])[] = [];
  for (const { code, rgb } of PIGMENTS) pigment[code] = rgb;
  const share = cover / 100;
  diffuse(out, size, (p, rgb) => {
    const paper = codes[p] === VEIL.white ? PANEL_RGB.white : codes[p] === VEIL.black ? PANEL_RGB.black : undefined;
    if (!paper) return false;
    const behind = pigment[at(p)];
    for (let c = 0; c < 3; c++) rgb[c] = paper[c] * share + behind[c] * (1 - share);
    return true;
  });
  return out;
}
