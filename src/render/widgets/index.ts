import type { WidgetType } from "../../layout/schema";
import { Countdown, Electricity, List, Meals, Notes, Text } from "./agent";
import { DateHeading, People, Upcoming } from "./calendar";
import type { WidgetRenderer } from "./ui";
import { Forecast, Hours, Scene, Sun, Weather } from "./weather";

/**
 * Every widget a layout file can name. To add one: define its options in
 * src/layout/schema.ts, write the component, register it here, run
 * `pnpm schema`, and describe it in docs/layout.md.
 */
export const renderers: { [T in WidgetType]: WidgetRenderer<T> } = {
  scene: Scene,
  date: DateHeading,
  sun: Sun,
  weather: Weather,
  hours: Hours,
  forecast: Forecast,
  people: People,
  upcoming: Upcoming,
  notes: Notes,
  list: List,
  meals: Meals,
  countdown: Countdown,
  electricity: Electricity,
  text: Text,
};
