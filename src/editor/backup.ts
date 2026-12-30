import { z } from "zod";
import { Settings } from "../content";
import { ORIENTATIONS } from "../device/spec";
import { type Frame, FrameOptions, frameIn, frameName, MAX_FRAMES, Model } from "../frames";
import { place } from "../layout/engine";
import { parseLayout } from "../layout/schema";
import type { BoardState } from "../state/state";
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
    version: z.literal(1),
    settings: Settings,
    notes,
    lists,
    meals,
    countdowns,
    frames: z
      .record(
        z.string().refine((name) => frameName(name) === name, "is not a name for a frame"),
        FrameOptions.omit({ downloadUrl: true }).extend({
          model: Model,
          layouts: z.object({ portrait: z.unknown(), landscape: z.unknown() }).partial().strict(),
        }),
      )
      .refine((f) => Object.keys(f).length <= MAX_FRAMES, `there can be at most ${MAX_FRAMES} frames`),
  })
  .strict();

export type Backup = z.input<typeof Backup>;

export function backupOf({ rev: _, frames, ...content }: BoardState): Backup {
  return {
    version: 1,
    ...content,
    frames: Object.fromEntries(Object.entries(frames).map(([name, { downloadUrl: _, ...frame }]) => [name, frame])) as Backup["frames"],
  };
}

export class BackupError extends Error {}

/**
 * What to store from a file. The content in it takes the place of what there
 * is, and so do the frames, but for those the file does not have. A background
 * that is not here is left out, and `lost` says how many there were.
 */
export function fromBackup(file: unknown, state: BoardState, backgrounds: string[]): { content: Omit<BoardState, "rev">; lost: number } {
  if (typeof file !== "object" || file === null || !("version" in file) || !("frames" in file)) {
    throw new BackupError("This is not a file that was exported here");
  }
  const parsed = Backup.safeParse(file);
  if (!parsed.success) {
    // By place, never by value: there are addresses in it.
    const { path, message } = parsed.error.issues[0];
    throw new BackupError(`Something in the file is not valid: ${path.join(" ")} ${message}`);
  }
  const { version: _, frames, settings, ...content } = parsed.data;
  let lost = 0;
  const layoutFrom = (name: string, { model }: Pick<Frame, "model">, orientation: string, raw: unknown) => {
    const { layout, problems } = parseLayout(raw);
    const wrong = layout ? place(layout).problems : problems;
    if (!layout || wrong.length > 0) throw new BackupError(`A layout of "${name}" is not valid: ${wrong.join("; ")}`);
    if (layout.frame !== model || layout.orientation !== orientation) throw new BackupError(`A layout of "${name}" is for another frame`);
    if (!layout.background || backgrounds.includes(layout.background)) return layout;
    lost++;
    const { background: _, ...without } = layout;
    return without;
  };
  const restored: Record<string, Frame> = {};
  for (const [name, { layouts, ...frame }] of Object.entries(frames)) {
    const { downloadUrl } = frameIn(state.frames, name) ?? {};
    restored[name] = { ...frame, ...(downloadUrl ? { downloadUrl } : {}), layouts: {} };
    for (const o of ORIENTATIONS) if (layouts[o] !== undefined) restored[name].layouts[o] = layoutFrom(name, frame, o, layouts[o]);
  }
  const all = { ...state.frames, ...restored };
  if (Object.keys(all).length > MAX_FRAMES) throw new BackupError(`There can be at most ${MAX_FRAMES} frames`);
  return { content: { ...contentToStore({ settings, ...content }, state), frames: all } as Omit<BoardState, "rev">, lost };
}
