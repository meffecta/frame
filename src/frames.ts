import { z } from "zod";
import { parseHHMM, type Wakes } from "./device/schedule";
import type { FrameSettings } from "./device/settings";
import { FRAMES, type FrameModel, MAX_SETTING_LENGTH, type Way } from "./device/spec";
import { changesOf, showsOf } from "./shows";
import type { Plan } from "./shows-schema";

/**
 * The frames that use this deployment. A frame is known by the user name it
 * logs in with, so any number of them can share the addresses and the
 * password. One that calls for the first time is added by itself.
 */

const wakeTime = z.string().refine((s) => {
  try {
    parseHHMM(s);
    return true;
  } catch {
    return false;
  }
}, "must be a time like 06:00");

/** What can be set for a frame. */
export const FrameOptions = z
  .object({
    /** What people call it. Without one: its user name. */
    label: z.string().trim().max(40).optional(),
    /** Local times it wakes up and fetches a new image. */
    wakeTimes: z.array(wakeTime).min(1).max(24).default(["06:00", "12:00", "17:00"]),
    /** Warn on the image below this voltage. The frame stops updating at 4000. */
    lowBatteryMv: z.number().int().min(0).max(10_000).default(4400),
    /** The rest is passed on to the frame in /settings.json. Left out: it keeps what it has. */
    autoRotation: z.boolean().optional(),
    motionWakeup: z.boolean().optional(),
    /** A frame that is given a wrong address can only be reached over Bluetooth, so it has to look like one of ours. */
    downloadUrl: z
      .string()
      .trim()
      .max(MAX_SETTING_LENGTH)
      .refine((s) => /^https?:\/\//.test(s) && URL.canParse(s), "is not an http(s) address")
      .refine((s) => URL.canParse(s) && new URL(s).pathname.endsWith("/frame.bmp"), "must end in /frame.bmp")
      .optional(),
  })
  .strict();
export type FrameOptions = z.output<typeof FrameOptions>;

export interface Frame extends FrameOptions {
  model: FrameModel;
  /** Which layouts it shows, and when (src/shows.ts). */
  shows: Plan;
}
export type Frames = Record<string, Frame>;

export const MAX_FRAMES = 12;

/** The frame there is before any has called, so that there is something to arrange. */
export const FIRST = "frame";

/** The name a frame has here, from the user name it logs in with. Always gives one: a frame on a wall cannot be asked again. */
export const frameName = (user: string): string =>
  user
    .replace(/[\p{Cc}:]/gu, "")
    .trim()
    .replace(/^_+/, "") // "__proto__" is no key for an object
    .toLowerCase()
    .slice(0, 40) || FIRST;
export const Model = z.enum(FRAMES);

export const newFrame = (model: FrameModel): Frame => ({ ...FrameOptions.parse({}), model, shows: {} });

/** Names come from outside, and "constructor" is on every object. */
export const frameIn = (frames: Frames, name: string): Frame | undefined => (Object.hasOwn(frames, name) ? frames[name] : undefined);

export const framesOf = (frames: Frames): Frames => (Object.keys(frames).length > 0 ? frames : { [FIRST]: newFrame("L") });

/** When a frame that stands this way wakes: at its own times, and when it is time for another layout. */
export const wakesOf = (frame: Pick<Frame, "wakeTimes" | "model" | "shows">, way: Way): Wakes => [
  ...frame.wakeTimes,
  ...changesOf(showsOf(frame, way)),
];

export const labelOf = (name: string, frame: Pick<Frame, "label">): string => frame.label || name;

/**
 * Which frame is calling, by its user name. Two models that log in with the
 * same name are told apart: the second is called "frame-7", say. Two of the
 * same model are not, and show the same picture.
 */
export function nameFor(frames: Frames, user: string, model: FrameModel): string {
  const known = frameIn(frames, user);
  return known && known.model !== model ? `${user}-${model.toLowerCase()}` : user;
}

/** What /settings.json tells a frame to change about itself. Only what is set: it leaves alone what is not mentioned. */
export function settingsFor(frame: Frame, newPassword?: string): FrameSettings {
  const { downloadUrl, autoRotation, motionWakeup } = frame;
  return {
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(newPassword ? { httpAuthPassword: newPassword } : {}),
    ...(motionWakeup === undefined ? {} : { motionWakeup }),
    ...(autoRotation === undefined ? {} : { autoRotation }),
  };
}
