import { Color, capitalize, Dot, defineWidget, HEAD_H, Label, LINE_H, Line, MiniWeather, startOfLocalDay, T, TIME_W } from "../kit";
import { allocateRows, type BoardItem, type BoardLane, familyBoard } from "../render/board";
import type { Strings } from "../render/i18n";
import { calendar } from "../sources/calendar";
import { weather } from "../sources/weather";

const NAME_COL = 172;
const LANE_PAD = 10;
const LANE_RULE = 2;

/** One row per person, today and tomorrow side by side. */
export const people = defineWidget({
  type: "people",
  name: "Everyone's day",
  group: "Family",
  description:
    "One row per family member with today and tomorrow side by side. Reminders (all-day events, titles starting with '!', notes for a person) are in bold.",
  requires: (config) => (config.people.length > 0 || config.calendars.length > 0 ? undefined : "set PEOPLE or CALENDARS"),
  uses: () => ({ calendar: calendar(), weather: weather() }),
  row: { height: 420 },
  render({ data, rect, ctx, t }) {
    const { config } = ctx;
    const board = familyBoard(ctx, data.calendar);
    const gap = 40;
    const dayCol = Math.floor((rect.w - NAME_COL - gap) / 2);
    const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
    const short = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", month: "short", timeZone: config.timezone });
    const tomorrowW = data.weather?.days.find((d) => d.date === board.tomorrow);

    const overhead = 2 * LANE_PAD + LANE_RULE;
    const needs = board.lanes.map((l) => Math.max(1, l.today.length, l.tomorrow.length));
    const rows = allocateRows(needs, rect.h - HEAD_H, LINE_H, overhead, 0);
    // Spare height goes into the rows as air, up to a point.
    const used = rows.reduce((sum, r) => sum + overhead + r * LINE_H, 0);
    const air = Math.max(0, Math.min(24, Math.floor((rect.h - HEAD_H - used) / (2 * Math.max(1, rows.length)))));

    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
        <div style={{ display: "flex", height: HEAD_H, flexShrink: 0 }}>
          <div style={{ width: NAME_COL, flexShrink: 0 }} />
          <div style={{ display: "flex", width: dayCol, marginRight: gap }}>
            <Label text={capitalize(rel.format(0, "day"))} />
          </div>
          <div style={{ display: "flex", width: dayCol, justifyContent: "space-between" }}>
            <div style={{ display: "flex" }}>
              <Label text={capitalize(rel.format(1, "day"))} />
              <div style={{ fontSize: T.small, fontWeight: 400, marginLeft: 12, whiteSpace: "nowrap" }}>
                {short.format(startOfLocalDay(board.tomorrow, config.timezone)).replace(/\./g, "")}
              </div>
            </div>
            {tomorrowW && dayCol >= 420 ? (
              <div style={{ display: "flex", height: 40, marginTop: -5 }}>
                <MiniWeather day={tomorrowW} />
              </div>
            ) : null}
          </div>
        </div>
        {board.lanes.map((lane, i) => (
          <LaneRow lane={lane} rows={rows[i]} dayCol={dayCol} gap={gap} pad={LANE_PAD + air} t={t} />
        ))}
      </div>
    );
  },
});

function LaneRow({
  lane,
  rows,
  dayCol,
  gap,
  pad,
  t,
}: {
  lane: BoardLane;
  rows: number;
  dayCol: number;
  gap: number;
  pad: number;
  t: Strings;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
      <div style={{ height: LANE_RULE, backgroundColor: Color.black, width: "100%" }} />
      <div style={{ display: "flex", paddingTop: pad, paddingBottom: pad, height: 2 * pad + rows * LINE_H }}>
        <div style={{ display: "flex", alignItems: "center", width: NAME_COL, height: LINE_H, flexShrink: 0 }}>
          <Dot color={lane.lane.color} size={20} />
          <div style={{ fontSize: T.body, fontWeight: 600, marginLeft: 16, whiteSpace: "nowrap" }}>{lane.lane.name}</div>
        </div>
        <Cell items={lane.today} rows={rows} width={dayCol} marginRight={gap} t={t} />
        <Cell items={lane.tomorrow} rows={rows} width={dayCol} marginRight={0} t={t} />
      </div>
    </div>
  );
}

function Cell({
  items,
  rows,
  width,
  marginRight,
  t,
}: {
  items: BoardItem[];
  rows: number;
  width: number;
  marginRight: number;
  t: Strings;
}) {
  const overflow = items.length > rows;
  const shown = overflow ? items.slice(0, rows - 1) : items;
  return (
    <div style={{ display: "flex", flexDirection: "column", width, marginRight, flexShrink: 0 }}>
      {shown.map((item) => (
        <ItemRow item={item} />
      ))}
      {overflow ? (
        <div style={{ display: "flex", alignItems: "center", height: LINE_H, fontSize: T.small, fontWeight: 500 }}>
          {t.more(items.length - shown.length)}
        </div>
      ) : null}
    </div>
  );
}

/** An event line: the time, then what. A reminder has no time and stands in bold at the edge of the column. */
function ItemRow({ item }: { item: BoardItem }) {
  return (
    <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
      {item.time ? <div style={{ width: TIME_W, flexShrink: 0, fontSize: T.body, fontWeight: 400 }}>{item.time}</div> : null}
      <Line text={item.title} weight={item.reminder ? 600 : 400} />
    </div>
  );
}
