import type { Config } from "../config";
import { assign, EVERYONE, type Lane, lanesFor } from "../people";
import { type AgendaItem, buildAgenda, type CalendarEvent } from "../sources/calendar";
import { addDays, localDateKey } from "../time";

/**
 * Calendar data shaped for the family board: one row per person with today
 * and tomorrow side by side, then a compact list of the days after.
 */

export interface BoardItem {
  time?: string; // local HH:MM, undefined for all-day / continuing
  title: string;
  reminder: boolean;
  /** Started on an earlier day (multi-day or past-midnight events). */
  continued: boolean;
}

export interface BoardLane {
  lane: Lane;
  today: BoardItem[];
  tomorrow: BoardItem[];
}

export interface UpcomingItem extends BoardItem {
  lane: Lane;
}

export interface UpcomingDay {
  date: string;
  items: UpcomingItem[];
}

export interface Board {
  today: string;
  tomorrow: string;
  lanes: BoardLane[];
  upcoming: UpcomingDay[];
}

export function buildBoard(events: CalendarEvent[], config: Config, now: Date, everyoneLabel: string): Board {
  const tz = config.timezone;
  const today = localDateKey(now, tz);
  const lanes = lanesFor(config, everyoneLabel);
  const agenda = buildAgenda(events, today, config.calendarDays, tz);
  const nowMs = now.getTime();

  const toItems = (items: AgendaItem[], dropPast: boolean) =>
    items
      .filter((i) => !dropPast || i.event.allDay || Date.parse(i.event.end) > nowMs || Date.parse(i.event.start) > nowMs)
      .map((i) => ({ item: i, a: assign(i.event, lanes) }));

  const day = (offset: number) => agenda.find((d) => d.date === addDays(today, offset))?.items ?? [];
  const todayItems = toItems(day(0), true);
  const tomorrowItems = toItems(day(1), false);

  const forLane = (list: ReturnType<typeof toItems>, laneId: string): BoardItem[] =>
    list.filter((x) => x.a.lanes.includes(laneId)).map((x) => boardItem(x.item, x.a.title, x.a.reminder));

  const boardLanes = lanes
    .map((lane) => ({ lane, today: forLane(todayItems, lane.id), tomorrow: forLane(tomorrowItems, lane.id) }))
    // People always get a row; the shared row only when it has something.
    .filter((l) => l.lane.id !== EVERYONE || l.today.length + l.tomorrow.length > 0);

  const upcoming: UpcomingDay[] = agenda
    .slice(2)
    .map((d) => ({
      date: d.date,
      // Multi-day events are listed only on the day they start.
      items: toItems(
        d.items.filter((i) => !i.continued),
        false,
      ).flatMap((x) => {
        // On the overview, an event shared by several people is listed once.
        const lane = x.a.lanes.length === 1 ? lanes.find((l) => l.id === x.a.lanes[0])! : lanes.find((l) => l.id === EVERYONE)!;
        return [{ ...boardItem(x.item, x.a.title, x.a.reminder), lane }];
      }),
    }))
    .filter((d) => d.items.length > 0);

  return { today, tomorrow: addDays(today, 1), lanes: boardLanes, upcoming };
}

function boardItem(item: AgendaItem, title: string, reminder: boolean): BoardItem {
  return { time: item.startTime, title, reminder, continued: item.continued };
}

/**
 * Split a vertical budget between lanes (rows of fixed height) and the
 * upcoming list. Every lane gets one row, then extra rows go round-robin to
 * lanes that need them, keeping `upcomingMin` px for the upcoming list.
 */
export function allocateRows(needs: number[], available: number, rowH: number, laneOverhead: number, upcomingMin: number): number[] {
  const rows = needs.map(() => 1);
  const used = () => rows.reduce((sum, r) => sum + laneOverhead + r * rowH, 0);
  let progress = true;
  while (progress) {
    progress = false;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] < needs[i] && used() + rowH <= available - upcomingMin) {
        rows[i]++;
        progress = true;
      }
    }
  }
  return rows;
}
