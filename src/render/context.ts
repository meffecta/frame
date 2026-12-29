import { type SunDay, sunDay } from "../astro";
import type { Config } from "../config";
import { type WakeWindow, wakeWindow } from "../device/schedule";
import { Color } from "../device/spec";
import type { Telemetry } from "../device/telemetry";
import type { Layout, WidgetType } from "../layout/schema";
import { EVERYONE } from "../people";
import type { AlmanacDay } from "../sources/almanac";
import type { DashboardData } from "../sources/index";
import type { WeatherData } from "../sources/yr";
import { type BoardState, type Note, prune } from "../state/state";
import { addDays, localDateKey, startOfLocalDay } from "../time";
import { type Board, buildBoard } from "./board";
import { type Strings, strings } from "./i18n";
import { buildScene, type SceneModel } from "./scene";

/** Everything a widget may draw from, worked out once per render. */
export interface RenderContext {
  now: Date;
  config: Config;
  layout: Layout;
  data: DashboardData;
  weather?: WeatherData;
  /** Agent state with expired entries removed. */
  state: BoardState;
  t: Strings;
  /** Local YYYY-MM-DD. */
  today: string;
  tomorrow: string;
  /** The hours this image will be on the wall. */
  window: WakeWindow;
  board?: Board;
  /** Notes for everyone (notes for a person are in that person's row). */
  notes: Note[];
  almanac: Record<string, AlmanacDay>;
  sun?: { day: SunDay; tomorrow: SunDay; changeMinutes: number };
  scene: SceneModel;
  font: string;
  /** Theme accent as a panel colour. */
  accent: string;
  telemetry?: Telemetry;
}

export interface ContextInput {
  now: Date;
  config: Config;
  layout: Layout;
  data: DashboardData;
  state: BoardState;
  telemetry?: Telemetry;
}

export function buildContext({ now, config, layout, data, state: rawState, telemetry }: ContextInput): RenderContext {
  const tz = config.timezone;
  const t = strings(config.locale);
  const today = localDateKey(now, tz);
  const tomorrow = addDays(today, 1);
  const state = prune(rawState, today);
  const window = wakeWindow(now, config.wakeTimes, tz);
  const weather = data.weather?.data;
  const almanac = data.almanac?.data.days ?? {};
  const has = (type: WidgetType) => layout.rows.some((r) => r.widgets.some((w) => w.type === type));

  const showBoard = data.calendar || config.people.length > 0 || config.calendars.length > 0;
  const board = showBoard ? buildBoard(data.calendar?.data.events ?? [], config, now, t.everyone) : undefined;

  // Notes for a person go in that person's row. Notes for everyone go to the
  // notes widget, or to the shared row when the layout has no notes widget.
  const notes: Note[] = [];
  const shared: Note[] = [];
  for (const note of state.notes) {
    const lane = note.person && board?.lanes.find((l) => l.lane.name.toLocaleLowerCase() === note.person!.toLocaleLowerCase());
    if (lane) lane.today.unshift({ title: note.text, reminder: true, continued: false });
    else {
      const general = note.person ? { ...note, text: `${note.person}: ${note.text}` } : note;
      if (has("notes") || !board || !has("people")) notes.push(general);
      else shared.push(general);
    }
  }
  if (board && shared.length > 0) {
    let lane = board.lanes.find((l) => l.lane.id === EVERYONE);
    if (!lane) {
      lane = { lane: { id: EVERYONE, name: t.everyone, color: "black" }, today: [], tomorrow: [] };
      board.lanes.push(lane);
    }
    lane.today.unshift(...shared.map((n) => ({ title: n.text, reminder: true, continued: false })));
  }

  let sun: RenderContext["sun"];
  if (config.location) {
    const { lat, lon } = config.location;
    const bounds = (key: string) => [startOfLocalDay(key, tz), startOfLocalDay(addDays(key, 1), tz)] as const;
    const day = sunDay(...bounds(today), lat, lon);
    const yesterday = sunDay(...bounds(addDays(today, -1)), lat, lon);
    sun = { day, tomorrow: sunDay(...bounds(tomorrow), lat, lon), changeMinutes: day.daylightMinutes - yesterday.daylightMinutes };
  }

  return {
    now,
    config,
    layout,
    data,
    weather,
    state,
    t,
    today,
    tomorrow,
    window,
    board,
    notes,
    almanac,
    sun,
    scene: buildScene({ config, window, weather, flag: Boolean(almanac[localDateKey(window.start, tz)]?.flagDay) }),
    font: layout.theme.font,
    accent: Color[layout.theme.accent],
    telemetry,
  };
}
