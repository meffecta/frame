import portrait from "../../layout.json";
import small from "../../layout-7.json";
import smallLandscape from "../../layout-7-landscape.json";
import landscape from "../../layout-landscape.json";
import type { Board, FrameModel, Orientation } from "../device/spec";
import { type Layout, parseLayout } from "./schema";

function bundled(file: string, input: unknown): Layout {
  const r = parseLayout(input);
  if (!r.layout) throw new Error(`${file} is invalid: ${r.problems.join("; ")}`);
  return r.layout;
}

/** The layouts shipped with the Worker, at the repo root: for each frame, one for each way it can stand. */
export const DEFAULT_LAYOUTS: Record<FrameModel, Record<Orientation, Layout>> = {
  L: { portrait: bundled("layout.json", portrait), landscape: bundled("layout-landscape.json", landscape) },
  "7": { portrait: bundled("layout-7.json", small), landscape: bundled("layout-7-landscape.json", smallLandscape) },
};

/** The layouts that have been set for a frame. */
export type CustomLayouts = Partial<Record<Orientation, unknown>>;

/** The layout to draw for a frame that stands like this: the one that was set if it is valid, else the bundled one. */
export function resolveLayout(custom: CustomLayouts, board: Board): { layout: Layout; custom: boolean; problems: string[] } {
  const bundled = { layout: DEFAULT_LAYOUTS[board.frame][board.orientation], custom: false };
  const own = custom[board.orientation];
  if (own === undefined) return { ...bundled, problems: [] };
  const r = parseLayout(own);
  if (!r.layout) return { ...bundled, problems: r.problems };
  const { frame, orientation } = r.layout;
  if (frame !== board.frame || orientation !== board.orientation) return { ...bundled, problems: ["it is made for another kind of frame"] };
  return { layout: r.layout, custom: true, problems: [] };
}
