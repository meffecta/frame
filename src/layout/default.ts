import portrait from "../../layout.json";
import landscape from "../../layout-landscape.json";
import type { Orientation } from "../device/spec";
import { type Layout, parseLayout } from "./schema";

function bundled(file: string, input: unknown): Layout {
  const r = parseLayout(input);
  if (!r.layout) throw new Error(`${file} is invalid: ${r.problems.join("; ")}`);
  return r.layout;
}

/** The layouts shipped with the Worker, at the repo root: one for each way the frame can stand. */
export const DEFAULT_LAYOUTS: Record<Orientation, Layout> = {
  portrait: bundled("layout.json", portrait),
  landscape: bundled("layout-landscape.json", landscape),
};

/** Layouts set through the API or the editor. */
export type CustomLayouts = Partial<Record<Orientation, unknown>>;

/** The layout to draw when the frame stands like this: the one that was set if it is valid, else the bundled one. */
export function resolveLayout(custom: CustomLayouts, orientation: Orientation): { layout: Layout; custom: boolean; problems: string[] } {
  const bundled = { layout: DEFAULT_LAYOUTS[orientation], custom: false };
  if (custom[orientation] === undefined) return { ...bundled, problems: [] };
  const r = parseLayout(custom[orientation]);
  return r.layout ? { layout: r.layout, custom: true, problems: [] } : { ...bundled, problems: r.problems };
}
