import { MAX_SETTING_LENGTH } from "./device/spec";

/**
 * What opens the system: the only settings that are not made in the editor.
 * They are secrets of the Worker, or lines in .dev.vars. Everything else is
 * content (src/content.ts) or belongs to a frame (src/frames.ts).
 */
export interface RawAccess {
  FRAME_PASSWORD?: string;
  FRAME_NEW_PASSWORD?: string;
  EDITOR_PASSWORD?: string;
  API_TOKEN?: string;
}

export interface Access {
  /** The frames' login. `newPassword` is the one they are being moved to. Both work until the change is finished. */
  auth?: { password: string; newPassword?: string };
  /** The login for the editor, which no frame has. Without it the editor is off. */
  editorPassword?: string;
  /** Bearer token for /api and /mcp. Agents cannot change anything without it. */
  apiToken?: string;
  /** What is wrong with them, without repeating any. */
  problems: string[];
}

/** The login opens the calendars and photos to anyone who has the address, so it may not be easy to guess. */
export const MIN_PASSWORD_LENGTH = 12;
const MIN_TOKEN_LENGTH = 16;

export function parseAccess(raw: RawAccess): Access {
  const problems: string[] = [];
  const password = (name: "FRAME_PASSWORD" | "FRAME_NEW_PASSWORD" | "EDITOR_PASSWORD") => {
    const value = raw[name];
    if (!value) return undefined;
    if (value.length >= MIN_PASSWORD_LENGTH) return value;
    problems.push(`${name} is shorter than ${MIN_PASSWORD_LENGTH} characters`);
    return undefined;
  };

  const current = password("FRAME_PASSWORD");
  let newPassword = password("FRAME_NEW_PASSWORD");
  if (newPassword && newPassword.length > MAX_SETTING_LENGTH) {
    problems.push(`FRAME_NEW_PASSWORD is longer than ${MAX_SETTING_LENGTH} characters`);
    newPassword = undefined;
  }

  let editorPassword = password("EDITOR_PASSWORD");
  if (editorPassword && (editorPassword === raw.FRAME_PASSWORD || editorPassword === raw.FRAME_NEW_PASSWORD)) {
    problems.push("EDITOR_PASSWORD is the same as the frame's");
    editorPassword = undefined;
  }

  let apiToken = raw.API_TOKEN?.trim() || undefined;
  if (apiToken && apiToken.length < MIN_TOKEN_LENGTH) {
    problems.push(`API_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters`);
    apiToken = undefined;
  }

  return { auth: current ? { password: current, newPassword } : undefined, editorPassword, apiToken, problems };
}
