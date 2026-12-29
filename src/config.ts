import { parseHHMM } from "./device/schedule";
import { type FrameSettings, MIN_PASSWORD_LENGTH, parseFrameSettings, type RawFrameSettings } from "./device/settings";
import type { ColorName } from "./device/spec";
import { COLOR_NAMES } from "./device/spec";

/**
 * Raw string settings, as Worker vars/secrets or a .dev.vars file provide them.
 * These are the household's; a data source declares its own (src/sources/).
 */
export interface RawConfig extends RawFrameSettings {
  TIMEZONE?: string;
  LOCALE?: string;
  LATITUDE?: string;
  LONGITUDE?: string;
  LOCATION_NAME?: string;
  WAKE_TIMES?: string;
  CALENDARS?: string;
  CALENDAR_DAYS?: string;
  PEOPLE?: string;
  LOW_BATTERY_MV?: string;
  FRAME_USER?: string;
  FRAME_PASSWORD?: string;
  EDITOR_PASSWORD?: string;
  API_TOKEN?: string;
}

export interface CalendarConfig {
  name: string;
  color: ColorName;
  url: string;
}

export interface PersonConfig {
  name: string;
  color: ColorName;
}

export interface Config {
  timezone: string;
  locale: string;
  location?: { lat: number; lon: number; name?: string };
  wakeTimes: string[];
  calendars: CalendarConfig[];
  calendarDays: number;
  /** Family members, each shown as a row. Empty: one row per calendar instead. */
  people: PersonConfig[];
  lowBatteryMv: number;
  /** The user name of both logins. */
  user: string;
  /** The frame's login. `newPassword` is the one the frame is being moved to. Both work until the change is finished. */
  auth?: { password: string; newPassword?: string };
  /** The login for the editor, which the frame does not have. Without it the editor is off. */
  editorPassword?: string;
  /** What /settings.json tells the frame to change about itself. */
  frameSettings: FrameSettings;
  /** Bearer token for /api and /mcp. Agents cannot change anything without it. */
  apiToken?: string;
  /** Every setting as it was given, for the sources to read their own from. Holds secrets: never write it out. */
  env: Readonly<Record<string, string | undefined>>;
  /** Human-readable configuration problems; shown on /status and the image footer. */
  problems: string[];
}

export function parseConfig(raw: RawConfig | (RawConfig & Record<string, string>)): Config {
  const problems: string[] = [];

  const timezone = raw.TIMEZONE?.trim() || "UTC";
  if (!raw.TIMEZONE?.trim()) problems.push("TIMEZONE not set, using UTC");
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    problems.push(`TIMEZONE "${timezone}" is not a valid IANA zone`);
  }

  const locale = raw.LOCALE?.trim() || "en-GB";

  let location: Config["location"];
  if (raw.LATITUDE && raw.LONGITUDE) {
    const lat = Number(raw.LATITUDE);
    const lon = Number(raw.LONGITUDE);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      location = { lat: round4(lat), lon: round4(lon), name: raw.LOCATION_NAME?.trim() || undefined };
    } else problems.push("LATITUDE/LONGITUDE are not numbers");
  }

  let wakeTimes = (raw.WAKE_TIMES ?? "06:00,12:00,17:00")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  try {
    wakeTimes.forEach(parseHHMM);
  } catch (e) {
    problems.push(`WAKE_TIMES: ${(e as Error).message}`);
    wakeTimes = ["06:00"];
  }

  const calendars: CalendarConfig[] = [];
  for (const [i, entry] of splitEntries(raw.CALENDARS).entries()) {
    const parts = entry.split("|").map((s) => s.trim());
    const url = parts.at(-1) ?? "";
    const name = parts.length >= 2 ? parts[0] : `Calendar ${i + 1}`;
    const color = (parts.length >= 3 ? parts[1] : "black") as ColorName;
    if (!/^https?:\/\//.test(url) || !URL.canParse(url)) {
      problems.push(`CALENDARS entry ${i + 1} has no http(s) URL`);
      continue;
    }
    if (!COLOR_NAMES.includes(color) || color === "white") {
      problems.push(`CALENDARS entry ${i + 1}: colour "${color}" must be one of ${COLOR_NAMES.filter((c) => c !== "white").join(", ")}`);
    }
    calendars.push({
      name,
      color: COLOR_NAMES.includes(color) && color !== "white" ? color : "black",
      url: url.replace(/^webcal:/, "https:"),
    });
  }

  const people: PersonConfig[] = [];
  const defaultColors: ColorName[] = ["blue", "red", "green", "yellow", "black"];
  for (const [i, entry] of splitEntries(raw.PEOPLE).entries()) {
    const [name, colorRaw] = entry.split("|").map((s) => s.trim());
    if (!name) continue;
    const color = (colorRaw || defaultColors[i % defaultColors.length]) as ColorName;
    if (!COLOR_NAMES.includes(color) || color === "white") {
      problems.push(`PEOPLE: colour "${colorRaw}" for ${name} must be one of ${COLOR_NAMES.filter((c) => c !== "white").join(", ")}`);
    }
    people.push({ name, color: COLOR_NAMES.includes(color) && color !== "white" ? color : "black" });
  }

  const frameSettings = parseFrameSettings(raw, problems);
  if (raw.FRAME_PASSWORD && raw.FRAME_PASSWORD.length < MIN_PASSWORD_LENGTH) {
    problems.push(`FRAME_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters`);
  }
  const auth =
    raw.FRAME_PASSWORD && raw.FRAME_PASSWORD.length >= MIN_PASSWORD_LENGTH
      ? { password: raw.FRAME_PASSWORD, newPassword: frameSettings.httpAuthPassword }
      : undefined;

  let editorPassword = raw.EDITOR_PASSWORD || undefined;
  if (editorPassword && editorPassword.length < MIN_PASSWORD_LENGTH) {
    problems.push(`EDITOR_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters`);
    editorPassword = undefined;
  }
  if (editorPassword && (editorPassword === raw.FRAME_PASSWORD || editorPassword === raw.FRAME_NEW_PASSWORD)) {
    problems.push("EDITOR_PASSWORD is the same as the frame's");
    editorPassword = undefined;
  }

  const apiToken = raw.API_TOKEN?.trim() || undefined;
  if (apiToken && apiToken.length < 16) problems.push("API_TOKEN is shorter than 16 characters");

  return {
    timezone,
    locale,
    location,
    wakeTimes,
    calendars,
    calendarDays: clampInt(raw.CALENDAR_DAYS, 7, 2, 31),
    people,
    lowBatteryMv: clampInt(raw.LOW_BATTERY_MV, 4400, 0, 10_000),
    user: raw.FRAME_USER?.trim() || "frame",
    auth,
    editorPassword,
    frameSettings,
    apiToken: apiToken && apiToken.length >= 16 ? apiToken : undefined,
    env: raw as Config["env"],
    problems,
  };
}

function splitEntries(v: string | undefined): string[] {
  return (v ?? "")
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function clampInt(v: string | undefined, fallback: number, min: number, max: number): number {
  const n = v === undefined || v === "" ? fallback : Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
