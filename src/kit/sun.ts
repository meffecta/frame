import { type SunDay, sunDay } from "../astro";
import type { RenderContext } from "../render/context";
import { addDays, startOfLocalDay } from "../time";

/** Sunrise, sunset and daylight today and tomorrow. Undefined when the household has not said where it lives. */
export function sunTimes({ config, today }: RenderContext): { day: SunDay; tomorrow: SunDay; changeMinutes: number } | undefined {
  if (!config.location) return undefined;
  const { lat, lon } = config.location;
  const on = (key: string) => sunDay(startOfLocalDay(key, config.timezone), startOfLocalDay(addDays(key, 1), config.timezone), lat, lon);
  const day = on(today);
  return { day, tomorrow: on(addDays(today, 1)), changeMinutes: day.daylightMinutes - on(addDays(today, -1)).daylightMinutes };
}
