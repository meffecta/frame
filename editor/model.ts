import { sizeOf } from "../src/device/spec";
import { place } from "../src/layout/engine";
import type { AnyWidget, Layout, Row } from "../src/layout/schema";
import type { Shelf } from "./widgets";

/**
 * Every change the editor can make to a layout, as pure functions. Each one
 * returns a layout that is valid and fits the panel, or the same layout when
 * the change is not possible.
 */

/** Where a widget is: row, and place in the row. */
export interface Spot {
  row: number;
  at: number;
}
/** Where a widget can be dropped: beside others in a row, or in a new row of its own. */
export type Target = { row: number; at: number } | { newRow: number };

export const MAX_ROWS = 12;
export const MAX_IN_ROW = 6;
const MIN_ROW = 40;
/** What the rows that share the rest are left with, at the least. */
const MIN_FILL = 120;
const STEP = 4;
const COLUMNS = 12;

const snap = (n: number) => Math.round(n / STEP) * STEP;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Row heights in pixels, with "fill" worked out. */
export function heights(layout: Layout): number[] {
  const { placed } = place(layout);
  let n = 0;
  return layout.rows.map((r) => {
    const h = r.height === "fill" ? placed[n].rect.h : r.height;
    n += r.widgets.length;
    return h;
  });
}

/** Make the rows fit: one of them takes up the slack, and the tallest ones give way when there is too little room. */
export function fit(layout: Layout): Layout {
  const rows = layout.rows.map((r) => ({ ...r }));
  const px = (r: Row) => (r.height === "fill" ? 0 : r.height);
  if (!rows.some((r) => r.height === "fill")) {
    const tallest = rows.reduce((a, b) => (px(b) > px(a) ? b : a));
    tallest.height = "fill";
  }
  const fills = rows.filter((r) => r.height === "fill").length;
  const top = rows[0].bleed ? 0 : layout.margin;
  const room = sizeOf(layout).height - top - layout.margin - layout.gap * (rows.length - 1) - fills * MIN_FILL;
  for (let over = rows.reduce((sum, r) => sum + px(r), 0) - room; over > 0; ) {
    const tallest = rows.reduce((a, b) => (px(b) > px(a) ? b : a));
    const next = Math.max(MIN_ROW, px(tallest) - Math.max(STEP, Math.min(over, 40)));
    if (next === tallest.height) break;
    over -= px(tallest) - next;
    tallest.height = next;
  }
  return { ...layout, rows };
}

function attempt(layout: Layout, changed: Layout): Layout {
  const fitted = fit(changed);
  return place(fitted).problems.length > 0 ? layout : fitted;
}

function newRow(widget: AnyWidget, shelf: Shelf): Row {
  return { ...shelf[widget.type].row, rule: false, widgets: [{ ...widget, span: 1 }] };
}

/** The spans of a row as twelfths, so that a boundary can be moved in even steps. */
function twelfths(row: Row): number[] {
  const total = row.widgets.reduce((sum, w) => sum + w.span, 0);
  const exact = row.widgets.map((w) => (w.span / total) * COLUMNS);
  const spans = exact.map((e) => Math.max(1, Math.floor(e)));
  while (spans.reduce((a, b) => a + b, 0) < COLUMNS) {
    let most = 0;
    for (let i = 1; i < spans.length; i++) if (exact[i] - spans[i] > exact[most] - spans[most]) most = i;
    spans[most]++;
  }
  while (spans.reduce((a, b) => a + b, 0) > COLUMNS) spans[spans.indexOf(Math.max(...spans))]--;
  return spans;
}

const withSpans = (row: Row, spans: number[]): Row => ({ ...row, widgets: row.widgets.map((w, i) => ({ ...w, span: spans[i] })) });

/** Whether a widget may be dropped there. `from`: it is moved, not added. */
export function allows(layout: Layout, target: Target, from?: Spot): boolean {
  if ("newRow" in target) {
    if (from && layout.rows[from.row].widgets.length === 1) return target.newRow !== from.row && target.newRow !== from.row + 1;
    return layout.rows.length < MAX_ROWS;
  }
  if (from?.row === target.row) return target.at !== from.at && target.at !== from.at + 1;
  return layout.rows[target.row].widgets.length < MAX_IN_ROW;
}

export function add(layout: Layout, widget: AnyWidget, target: Target, shelf: Shelf): { layout: Layout; spot?: Spot } {
  if (!allows(layout, target)) return { layout };
  const rows = [...layout.rows];
  let spot: Spot;
  if ("newRow" in target) {
    rows.splice(target.newRow, 0, newRow(widget, shelf));
    spot = { row: target.newRow, at: 0 };
  } else {
    const row = rows[target.row];
    const widgets = [...row.widgets];
    const span = Math.max(1, Math.round(row.widgets.reduce((sum, w) => sum + w.span, 0) / row.widgets.length));
    widgets.splice(target.at, 0, { ...widget, span });
    rows[target.row] = { ...row, widgets };
    spot = target;
  }
  const next = attempt(layout, { ...layout, rows });
  return next === layout ? { layout } : { layout: next, spot };
}

export function remove(layout: Layout, { row, at }: Spot): Layout {
  const widgets = layout.rows[row].widgets.filter((_, i) => i !== at);
  if (widgets.length > 0) return { ...layout, rows: layout.rows.map((r, i) => (i === row ? { ...r, widgets } : r)) };
  if (layout.rows.length === 1) return layout;
  return attempt(layout, { ...layout, rows: layout.rows.filter((_, i) => i !== row) });
}

export function move(layout: Layout, from: Spot, target: Target, shelf: Shelf): { layout: Layout; spot: Spot } {
  if (!allows(layout, target, from)) return { layout, spot: from };
  const source = layout.rows[from.row];
  const widget = source.widgets[from.at];

  if ("newRow" in target && source.widgets.length === 1) {
    const rows = layout.rows.filter((_, i) => i !== from.row);
    const row = target.newRow > from.row ? target.newRow - 1 : target.newRow;
    rows.splice(row, 0, source);
    return { layout: attempt(layout, { ...layout, rows }), spot: { row, at: 0 } };
  }
  if (!("newRow" in target) && target.row === from.row) {
    const widgets = source.widgets.filter((_, i) => i !== from.at);
    const at = target.at > from.at ? target.at - 1 : target.at;
    widgets.splice(at, 0, widget);
    return {
      layout: { ...layout, rows: layout.rows.map((r, i) => (i === from.row ? { ...r, widgets } : r)) },
      spot: { row: from.row, at },
    };
  }

  const gone = source.widgets.length === 1;
  const rows = layout.rows.map((r, i) => (i === from.row ? { ...r, widgets: r.widgets.filter((_, j) => j !== from.at) } : r));
  const shift = (r: number) => (gone && r > from.row ? r - 1 : r);
  const without = { ...layout, rows: rows.filter((r) => r.widgets.length > 0) };
  const added = add(without, widget, "newRow" in target ? target : { row: shift(target.row), at: target.at }, shelf);
  return added.spot ? { layout: added.layout, spot: added.spot } : { layout, spot: from };
}

/** Move the line between a row and the next one, `dy` pixels down. */
export function resizeRow(layout: Layout, row: number, dy: number): Layout {
  const h = heights(layout);
  if (row < 0 || row >= h.length - 1) return layout;
  const upper = layout.rows[row].height;
  const lower = layout.rows[row + 1].height;
  const least = (height: Row["height"]) => (height === "fill" ? MIN_FILL : MIN_ROW);
  const both = h[row] + h[row + 1];
  if (both < least(upper) + least(lower)) return layout;
  const next = clamp(snap(h[row] + dy), least(upper), both - least(lower));
  const rows = [...layout.rows];
  // A row that shares the rest follows by itself, unless both do: then the upper one is settled.
  if (upper !== "fill" || lower === "fill") rows[row] = { ...rows[row], height: next };
  if (lower !== "fill") rows[row + 1] = { ...rows[row + 1], height: both - next };
  return attempt(layout, { ...layout, rows });
}

/** Move the line between a widget and the one to its right, `dx` pixels. */
export function resizeColumn(layout: Layout, { row, at }: Spot, dx: number): Layout {
  const r = layout.rows[row];
  if (at < 0 || at >= r.widgets.length - 1) return layout;
  const spans = twelfths(r);
  const { width } = sizeOf(layout);
  const inner = (r.bleed ? width : width - 2 * layout.margin) - layout.gap * (r.widgets.length - 1);
  const steps = clamp(Math.round((dx * COLUMNS) / inner), 1 - spans[at], spans[at + 1] - 1);
  spans[at] += steps;
  spans[at + 1] -= steps;
  return { ...layout, rows: layout.rows.map((x, i) => (i === row ? withSpans(x, spans) : x)) };
}

export function setRow(layout: Layout, row: number, change: Partial<Omit<Row, "widgets">>): Layout {
  return attempt(layout, { ...layout, rows: layout.rows.map((r, i) => (i === row ? { ...r, ...change } : r)) });
}

export function setWidget(layout: Layout, { row, at }: Spot, change: Record<string, unknown>): Layout {
  const edit = (w: AnyWidget) => {
    const next: AnyWidget = { ...w, ...change };
    for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
    return next;
  };
  return {
    ...layout,
    rows: layout.rows.map((r, i) => (i === row ? { ...r, widgets: r.widgets.map((w, j) => (j === at ? edit(w) : w)) } : r)),
  };
}

/** The text colour all widgets have, if it is the same. The paper behind it is the other one. */
export function inkOf(layout: Layout): AnyWidget["ink"] {
  const inks = new Set(layout.rows.flatMap((r) => r.widgets.flatMap((w) => w.ink ?? [])));
  return inks.size === 1 ? [...inks][0] : undefined;
}

export function setInk(layout: Layout, ink: "black" | "white"): Layout {
  return { ...layout, rows: layout.rows.map((r) => ({ ...r, widgets: r.widgets.map((w) => (w.ink ? { ...w, ink } : w)) })) };
}

export function setPage(layout: Layout, change: Partial<Pick<Layout, "margin" | "gap" | "theme" | "background" | "boxes">>): Layout {
  const next = { ...layout, ...change };
  if (next.background === undefined) delete next.background;
  return attempt(layout, next);
}
