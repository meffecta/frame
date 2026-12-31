import { BOARDS, type Board, boardKey, type FrameModel, type Orientation } from "../device/spec";
import { BUNDLED } from "./bundled";
import { type Layout, parseLayout } from "./schema";

/**
 * The layouts there are, for all frames to show. Each is made for one board: a
 * model, upright or on its side. For every board there is a standard one that
 * comes with the Worker. It is kept under the name of the board, and what is
 * saved there takes its place until it is removed.
 */
export type Layouts = Record<string, unknown>;

function bundled(board: Board): Layout {
  const r = parseLayout(BUNDLED[boardKey(board)]);
  if (!r.layout) throw new Error(`The layout for ${boardKey(board)} is invalid: ${r.problems.join("; ")}`);
  return r.layout;
}
const both = (frame: FrameModel): Record<Orientation, Layout> => ({
  portrait: bundled({ frame, orientation: "portrait" }),
  landscape: bundled({ frame, orientation: "landscape" }),
});
export const DEFAULT_LAYOUTS: Record<FrameModel, Record<Orientation, Layout>> = { L: both("L"), "7": both("7") };

export interface Resolved {
  id: string;
  layout: Layout;
  /** False: it is the bundled one. */
  custom: boolean;
  problems: string[];
}

/** A layout for this board: the one that was saved if it is valid, else the bundled one. */
export function resolveLayout(layouts: Layouts, board: Board, id: string): Resolved {
  const instead = { id, layout: DEFAULT_LAYOUTS[board.frame][board.orientation], custom: false };
  if (!Object.hasOwn(layouts, id)) return { ...instead, problems: id === boardKey(board) ? [] : ["it has been removed"] };
  const r = parseLayout(layouts[id]);
  if (!r.layout) return { ...instead, problems: r.problems };
  if (boardKey(r.layout) !== boardKey(board)) return { ...instead, problems: ["it is made for another kind of frame"] };
  return { id, layout: r.layout, custom: true, problems: [] };
}

export interface LibraryLayout {
  id: string;
  layout: Layout;
  /** It is the one a frame shows until another is chosen. */
  standard: boolean;
  /** It is as it was when it came with the Worker. */
  original: boolean;
}

/** All of them, the standard one of each board first. One that is no longer valid is left out: there is nothing to show of it. */
export function libraryOf(layouts: Layouts): LibraryLayout[] {
  const standard = BOARDS.map((board) => {
    const { id, layout, custom } = resolveLayout(layouts, board, boardKey(board));
    return { id, layout, standard: true, original: !custom };
  });
  const own = Object.entries(layouts).flatMap(([id, raw]) => {
    const { layout } = standard.some((s) => s.id === id) ? {} : parseLayout(raw);
    return layout ? [{ id, layout, standard: false, original: false }] : [];
  });
  return [...standard, ...own.sort((a, b) => (a.layout.name ?? "").localeCompare(b.layout.name ?? ""))];
}
