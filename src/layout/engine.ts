import { sizeOf } from "../device/spec";
import type { AnyWidget, Layout } from "./schema";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Placed {
  widget: AnyWidget;
  rect: Rect;
}

export interface Placement {
  placed: Placed[];
  /** y positions of row rules (drawn across the content width). */
  rules: number[];
  problems: string[];
}

/** Turn rows and spans into pixel rectangles on the board. */
export function place(layout: Layout): Placement {
  const { width, height } = sizeOf(layout.orientation);
  const { margin, gap, rows } = layout;
  const problems: string[] = [];
  const top = rows[0].bleed ? 0 : margin;
  const fixed = rows.reduce((sum, r) => sum + (r.height === "fill" ? 0 : r.height), 0);
  const fills = rows.filter((r) => r.height === "fill").length;
  const free = height - top - margin - gap * (rows.length - 1) - fixed;
  if (free < 0) problems.push(`Layout is ${-free}px too tall`);
  if (fills > 0 && free < 80 * fills) problems.push("Layout leaves too little room for its fill rows");
  const fillH = fills > 0 ? Math.max(0, Math.floor(free / fills)) : 0;

  const placed: Placed[] = [];
  const rules: number[] = [];
  let y = top;
  for (const row of rows) {
    const h = row.height === "fill" ? fillH : row.height;
    if (row.rule) rules.push(y - Math.round(gap / 2));
    const x0 = row.bleed ? 0 : margin;
    const inner = row.bleed ? width : width - 2 * margin;
    const total = row.widgets.reduce((sum, w) => sum + w.span, 0);
    const unit = (inner - gap * (row.widgets.length - 1)) / total;
    let x = x0;
    for (const widget of row.widgets) {
      const w = Math.round(unit * widget.span);
      placed.push({ widget, rect: { x: Math.round(x), y, w, h: Math.max(0, Math.min(h, height - y)) } });
      x += w + gap;
    }
    y += h + gap;
  }
  return { placed, rules, problems };
}
