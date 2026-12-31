import { z } from "zod";
import { emptySettings, Settings } from "../content";
import { FrameOptions, type Frames, frameIn, frameName, MAX_FRAMES, Model } from "../frames";
import { place } from "../layout/engine";
import { parseLayout } from "../layout/schema";
import { LayoutId, Plan } from "../shows-schema";
import { LIMITS } from "../state/limits";
import { type BoardState, misplaced } from "../state/state";
import { msg, Told } from "../told";
import { ContentInput, contentToStore } from "./content";

/**
 * Everything that is set in the editor, as one file to keep or to take to
 * another deployment. The calendars' addresses and the WiFi passwords are in
 * it, so whoever has the file can read the calendars and join the networks.
 * Photos are not: they are too large. Neither is the address a frame is to
 * move to, which an old file must not send it to.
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

export class BackupError extends Told {}

/**
 * What to store from a file. The content in it takes the place of what there
 * is, and so do the layouts and the frames, but for those the file does not
 * have. A background that is not here is left out, and `lost` says how many
 * there were.
 */
export function fromBackup(file: unknown, state: BoardState, backgrounds: string[]): { content: Omit<BoardState, "rev">; lost: number } {
  if (typeof file !== "object" || file === null || !("version" in file) || !("frames" in file)) {
    throw new BackupError(msg("This is not a file that was exported here"));
  }
  if (file.version !== 2) throw new BackupError(msg("This file is from another version of Frame"));
  const parsed = Backup.safeParse(file);
  if (!parsed.success) {
    // By place, never by value: there are addresses in it.
    const { path, message } = parsed.error.issues[0];
    throw new BackupError(msg("Something in the file is not valid: {what}", { what: `${path.join(" ")} ${message}` }));
  }
  const { version: _, frames, layouts, settings, ...content } = parsed.data;
  let lost = 0;
  const layoutFrom = (id: string, raw: unknown) => {
    const { layout, problems } = parseLayout(raw);
    const wrong = layout ? place(layout).problems : problems;
    if (!layout || wrong.length > 0) throw new BackupError(msg('The layout "{id}" is not valid: {why}', { id, why: wrong.join("; ") }));
    if (!layout.background || backgrounds.includes(layout.background)) return layout;
    lost++;
    const { background: _, ...without } = layout;
    return without;
  };
  const allLayouts = {
    ...state.layouts,
    ...Object.fromEntries(Object.entries(layouts).map(([id, raw]) => [id, layoutFrom(id, raw)])),
  };
  if (Object.keys(allLayouts).length > LIMITS.layouts)
    throw new BackupError(msg("There can be at most {max} layouts", { max: LIMITS.layouts }));
  const allFrames: Frames = { ...state.frames };
  for (const [name, frame] of Object.entries(frames)) {
    const { downloadUrl } = frameIn(state.frames, name) ?? {};
    allFrames[name] = { ...frame, ...(downloadUrl ? { downloadUrl } : {}) };
  }
  if (Object.keys(allFrames).length > MAX_FRAMES) throw new BackupError(msg("There can be at most {max} frames", { max: MAX_FRAMES }));
  // Also of the frames that stay: a layout they show can have been in the file.
  for (const [name, frame] of Object.entries(allFrames)) {
    const wrong = misplaced(allLayouts, frame);
    if (wrong) throw new BackupError(msg('What "{name}" shows is not valid: {why}', { name, why: wrong }));
  }
  // A network without a password in the file is open, whatever the one here with its id has.
  const nothing = { ...state, settings: emptySettings() };
  return {
    content: { ...contentToStore({ settings, ...content }, nothing), layouts: allLayouts, frames: allFrames } as Omit<BoardState, "rev">,
    lost,
  };
}
