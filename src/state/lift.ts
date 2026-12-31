import { ORIENTATIONS } from "../device/spec";
import { slug } from "./state";

/**
 * Layouts used to belong to a frame, one for each way up. This gives each a
 * name and a place among the layouts all frames share, and makes the frame show
 * it. For what is stored, and for files exported before.
 * To be deleted once every deployment has been through it.
 */
interface Old {
  label?: string;
  layouts?: Record<string, unknown>;
}
export function liftLayouts(frames: Record<string, Old>): { frames: Record<string, unknown>; layouts: Record<string, unknown> } {
  const layouts: Record<string, unknown> = {};
  const lifted = Object.entries(frames).map(([name, { layouts: own = {}, ...frame }]) => {
    const shows: Record<string, unknown> = {};
    for (const way of ORIENTATIONS) {
      if (!Object.hasOwn(own, way)) continue;
      const base = `${slug(name).slice(0, 24)}-${way}`;
      let id = base;
      for (let n = 2; Object.hasOwn(layouts, id); n++) id = `${base}-${n}`;
      // Called after the frame it was made on.
      layouts[id] = { ...(own[way] as object), name: frame.label || name };
      shows[way] = { always: id, times: [] };
    }
    return [name, { ...frame, shows }];
  });
  return { frames: Object.fromEntries(lifted), layouts };
}
