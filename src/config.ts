import type { Calendar, Network, Person, Settings } from "./content";
import type { Wakes } from "./device/schedule";
import type { Way } from "./device/spec";
import { type Frame, wakesOf } from "./frames";

/**
 * What drawing a board goes by: the settings under Content, what belongs to the
 * frame it is drawn for, and the keys of the data sources. Nothing here opens
 * the system; that is src/access.ts.
 */
export interface Config {
  timezone: string;
  locale: string;
  location?: { lat: number; lon: number; name?: string };
  calendars: Calendar[];
  calendarDays: number;
  people: Person[];
  /** The WiFi networks, with their passwords. Never write them out. */
  networks: Network[];
  /** When the frame the board is for wakes. */
  wakeTimes: Wakes;
  lowBatteryMv: number;
  /** What the sources have been set to, by their id. */
  sources: Settings["sources"];
  /** The Worker's secrets, for the sources to read their own keys from. Never write it out. */
  secrets: Readonly<Record<string, unknown>>;
  /** Shown on /status and at the bottom of the image. */
  problems: string[];
}

export function configFor(settings: Settings, secrets: Config["secrets"] = {}, problems: string[] = []): Config {
  const { place, timezone, ...rest } = settings;
  return {
    ...rest,
    timezone: timezone ?? "UTC",
    ...(place ? { location: place } : {}),
    wakeTimes: ["06:00", "12:00", "17:00"],
    lowBatteryMv: 4400,
    secrets,
    problems: [...problems, ...(timezone ? [] : ["Set the time zone in the editor, under Content"])],
  };
}

/** For a frame that stands this way. */
export const withFrame = (config: Config, frame: Frame, way: Way): Config => ({
  ...config,
  wakeTimes: wakesOf(frame, way),
  lowBatteryMv: frame.lowBatteryMv,
});
