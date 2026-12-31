import { z } from "zod";
import { Settings } from "../content";
import { FrameOptions, type Frames, frameIn, frameName, MAX_FRAMES, Model } from "../frames";
import { place } from "../layout/engine";
import { parseLayout } from "../layout/schema";
import { LayoutId, Plan } from "../shows";
import { liftLayouts } from "../state/lift";
import { type BoardState, LIMITS, misplaced } from "../state/state";
import { ContentInput, contentToStore } from "./content";

/**
 * Everything that is set in the editor, as one file to keep or to take to
 * another deployment. The calendars' addresses are in it, so whoever has the
 * file can read the calendars. Photos are not: they are too large. Neither is
 * the address a frame is to move to, which an old file must not send it to.
 */
const { notes, lists, meals, countdowns } = ContentInput.required().shape;
const Backup = z
  .object({
    version: z.literal(2),
    settings: Settings,
    notes,
    lists,
    meals,
    countdowns,
    layouts: z.record(LayoutId, z.unknown()),
    frames: z
      .record(
        z.string().refine((name) => frameName(name) === name, "is not a name for a frame"),
        FrameOptions.omit({ downloadUrl: true }).extend({
          model: Model,
          shows: Plan,
        }),
      )
      .refine((f) => Object.keys(f).length <= MAX_FRAMES, `there can be at most ${MAX_FRAMES} frames`),
  })
  .strict();

export type Backup = z.input<typeof Backup>;

export function backupOf({ rev: _, frames, ...content }: BoardState): Backup {
  return {
    version: 2,
    ...content,
    frames: Object.fromEntries(Object.entries(frames).map(([name, { downloadUrl: _, ...frame }]) => [name, frame])) as Backup["frames"],
  };
}

export class BackupError extends Error {}

/**
 * What to store from a file. The content in it takes the place of what there
 * is, and so do the layouts and the frames, but for those the file does not have. A background
 * that is not here is left out, and `lost` says how many there were.
 */
export function fromBackup(file: unknown, state: BoardState, backgrounds: string[]): { content: Omit<BoardState, "rev">; lost: number } {
  if (typeof file !== "object" || file === null || !("version" in file) || !("frames" in file)) {
    throw new BackupError("This is not a file that was exported here");
  }
  // Before version 2, every frame had layouts of its own.
  const parsed = Backup.safeParse(file.version === 1 ? { ...file, version: 2, ...liftLayouts(file.frames as never) } : file);
  if (!parsed.success) {
    // By place, never by value: there are addresses in it.
    const { path, message } = parsed.error.issues[0];
    throw new BackupError(`Something in the file is not valid: ${path.join(" ")} ${message}`);
  }
  const { version: _, frames, layouts, settings, ...content } = parsed.data;
  let lost = 0;
  const layoutFrom = (id: string, raw: unknown) => {
    const { layout, problems } = parseLayout(raw);
    const wrong = layout ? place(layout).problems : problems;
    if (!layout || wrong.length > 0) throw new BackupError(`The layout "${id}" is not valid: ${wrong.join("; ")}`);
    if (!layout.background || backgrounds.includes(layout.background)) return layout;
    lost++;
    const { background: _, ...without } = layout;
    return without;
  };
  const allLayouts = {
    ...state.layouts,
    ...Object.fromEntries(Object.entries(layouts).map(([id, raw]) => [id, layoutFrom(id, raw)])),
  };
  if (Object.keys(allLayouts).length > LIMITS.layouts) throw new BackupError(`There can be at most ${LIMITS.layouts} layouts`);
  const allFrames: Frames = { ...state.frames };
  for (const [name, frame] of Object.entries(frames)) {
    const { downloadUrl } = frameIn(state.frames, name) ?? {};
    allFrames[name] = { ...frame, ...(downloadUrl ? { downloadUrl } : {}) };
  }
  if (Object.keys(allFrames).length > MAX_FRAMES) throw new BackupError(`There can be at most ${MAX_FRAMES} frames`);
  // Also of the frames that stay: a layout they show can have been in the file.
  for (const [name, frame] of Object.entries(allFrames)) {
    const wrong = misplaced(allLayouts, frame);
    if (wrong) throw new BackupError(`What "${name}" shows is not valid: ${wrong}`);
  }
  return {
    content: { ...contentToStore({ settings, ...content }, state), layouts: allLayouts, frames: allFrames } as Omit<BoardState, "rev">,
    lost,
  };
}
