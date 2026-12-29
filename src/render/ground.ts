import { nearest } from "../device/quantize";
import { Code, OPEN, type Size, sizeOf } from "../device/spec";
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
  /** "box": a solid field. "open": straight on the photo, text outlined. "own": the widget fills its box itself. */
  kind: "box" | "open" | "own";
  ink: "black" | "white";
}

/** The outline that keeps text readable on a photo, in pixels. */
const OUTLINE = 4;
/** Kept free for the line of problems at the bottom of the image. */
const FOOTER = 46;

function kindOf(w: AnyWidget): Area["kind"] {
  const { surface } = widgetFor(w.type);
  return surface === "filled" ? "own" : surface === "paper" && w.box ? "box" : "open";
}

/**
 * One area per widget, in the order of the rows. Boxes grow into the gaps
 * around them so that neighbours join up: half way to another widget, all the
 * way to one that fills its own box.
 */
export function areas(layout: Layout, placed: { widget: AnyWidget; rect: Rect }[], photo: boolean): Area[] {
  const { gap, margin, rows } = layout;
  const { width, height } = sizeOf(layout.orientation);
  const half = Math.floor(gap / 2);
  let n = 0;
  const grid = rows.map((r) => r.widgets.map(() => placed[n++]));
  const rowKind = (r: number) => (grid[r]?.every((p) => kindOf(p.widget) === "own") ? "own" : grid[r] ? "other" : "edge");

  return grid.flatMap((row, r) =>
    row.map(({ widget, rect }, i): Area => {
      const ink = widget.ink ?? "black";
      // White text needs something to stand on when there is no photo.
      const kind = !photo && ink === "white" ? "box" : kindOf(widget);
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
      };
    }),
  );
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
 * gives it), with OPEN wherever the photo is to show.
 */
export function quantizeOpen(rgba: Uint8Array, list: Area[], size: Size): Uint8Array {
  const codes = new Uint8Array(size.width * size.height);
  for (let p = 0, i = 0; p < codes.length; p++, i += 4) {
    const a = rgba[i + 3];
    codes[p] = a < 128 ? OPEN : nearest((rgba[i] * 255) / a, (rgba[i + 1] * 255) / a, (rgba[i + 2] * 255) / a);
  }
  for (const { rect, kind, ink } of list) {
    if (kind === "box") {
      each(rect, size, (p) => {
        const i = p * 4;
        const rest = 255 - rgba[i + 3];
        const code = nearest(rgba[i] + rest, rgba[i + 1] + rest, rgba[i + 2] + rest);
        codes[p] = ink === "white" ? swap(code) : code;
      });
    } else if (kind === "open") {
      if (ink === "white") each(rect, size, (p) => (codes[p] = swap(codes[p])));
      outline(codes, rect, size, ink === "white" ? Code.black : Code.white);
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

/** Put the photo (two pixels to a byte, as in the BMP) where the board is open. Without one: white. */
export function fillOpen(codes: Uint8Array, photo?: Uint8Array): Uint8Array {
  const out = codes.slice();
  for (let p = 0; p < out.length; p++) {
    if (out[p] === OPEN) out[p] = photo ? (p & 1 ? photo[p >> 1] & 0x0f : photo[p >> 1] >> 4) : Code.white;
  }
  return out;
}
