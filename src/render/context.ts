import type { Config } from "../config";
import { type WakeWindow, wakeWindow } from "../device/schedule";
import { Color, sizeOf } from "../device/spec";
import type { Layout } from "../layout/schema";
import { type BoardState, prune } from "../state/state";
import { addDays, localDateKey } from "../time";
import type { FontName } from "./fonts";
import { type Strings, strings } from "./i18n";

/** What every widget knows without asking for it. Data from outside comes from sources instead (src/kit/source.ts). */
export interface RenderContext {
  now: Date;
  config: Config;
  layout: Layout;
  /** What agents have put on the board, without what has expired. */
  state: BoardState;
  t: Strings;
  /** Local YYYY-MM-DD. */
  today: string;
  tomorrow: string;
  /** The hours this image will be on the wall. */
  window: WakeWindow;
  /** Size of the board as it is read. */
  width: number;
  height: number;
  font: FontName;
  /** Theme accent as a panel colour. */
  accent: string;
}

export function buildContext({
  now,
  config,
  layout,
  state,
}: {
  now: Date;
  config: Config;
  layout: Layout;
  state: BoardState;
}): RenderContext {
  const today = localDateKey(now, config.timezone);
  return {
    now,
    config,
    layout,
    state: prune(state, today),
    t: strings(config.locale),
    today,
    tomorrow: addDays(today, 1),
    window: wakeWindow(now, config.wakeTimes, config.timezone),
    ...sizeOf(layout),
    font: layout.theme.font,
    accent: Color[layout.theme.accent],
  };
}
