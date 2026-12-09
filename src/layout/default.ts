import bundled from "../../layout.json";
import { type Layout, parseLayout } from "./schema";

/** The layout shipped with the Worker: layout.json at the repo root. */
export const DEFAULT_LAYOUT: Layout = (() => {
  const r = parseLayout(bundled);
  if (!r.layout) throw new Error(`layout.json is invalid: ${r.problems.join("; ")}`);
  return r.layout;
})();

/** The layout to draw: one set through the API if it is valid, else the bundled one. */
export function resolveLayout(custom: unknown): { layout: Layout; custom: boolean; problems: string[] } {
  if (custom === undefined || custom === null) return { layout: DEFAULT_LAYOUT, custom: false, problems: [] };
  const r = parseLayout(custom);
  if (r.layout) return { layout: r.layout, custom: true, problems: [] };
  return { layout: DEFAULT_LAYOUT, custom: false, problems: r.problems };
}
