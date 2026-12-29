import { MAX_SETTING_LENGTH } from "./spec";

/**
 * The settings file the offline firmware reads on every wake, before the image
 * (docs/device.md). The keys are the firmware's own. It leaves alone what the
 * file does not mention.
 */
export interface FrameSettings {
  downloadUrl?: string;
  httpAuthPassword?: string;
  motionWakeup?: boolean;
  autoRotation?: boolean;
}

export interface RawFrameSettings {
  FRAME_NEW_URL?: string;
  FRAME_NEW_PASSWORD?: string;
  MOTION_WAKEUP?: string;
  AUTO_ROTATION?: string;
}

/** The login opens the family's calendar and photos to anyone who has the address, so it may not be easy to guess. */
export const MIN_PASSWORD_LENGTH = 12;

/** A frame that is given a wrong address can only be reached over Bluetooth, so what is not valid is left out. */
export function parseFrameSettings(raw: RawFrameSettings, problems: string[]): FrameSettings {
  const settings: FrameSettings = {};

  const url = raw.FRAME_NEW_URL?.trim();
  if (url) {
    if (url.length > MAX_SETTING_LENGTH) problems.push(`FRAME_NEW_URL is longer than ${MAX_SETTING_LENGTH} characters`);
    else if (!/^https?:\/\//.test(url) || !URL.canParse(url)) problems.push("FRAME_NEW_URL is not an http(s) URL");
    else if (!new URL(url).pathname.endsWith("/frame.bmp")) problems.push("FRAME_NEW_URL must end in /frame.bmp");
    else settings.downloadUrl = url;
  }

  const password = raw.FRAME_NEW_PASSWORD;
  if (password) {
    if (password.length > MAX_SETTING_LENGTH) problems.push(`FRAME_NEW_PASSWORD is longer than ${MAX_SETTING_LENGTH} characters`);
    else if (password.length < MIN_PASSWORD_LENGTH) problems.push(`FRAME_NEW_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters`);
    else settings.httpAuthPassword = password;
  }

  const motionWakeup = parseSwitch("MOTION_WAKEUP", raw.MOTION_WAKEUP, problems);
  if (motionWakeup !== undefined) settings.motionWakeup = motionWakeup;
  const autoRotation = parseSwitch("AUTO_ROTATION", raw.AUTO_ROTATION, problems);
  if (autoRotation !== undefined) settings.autoRotation = autoRotation;

  return settings;
}

function parseSwitch(name: string, value: string | undefined, problems: string[]): boolean | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  if (v === "true" || v === "false") return v === "true";
  problems.push(`${name} must be true or false`);
  return undefined;
}
