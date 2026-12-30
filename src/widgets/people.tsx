import {
  Color,
  capitalize,
  Dot,
  defineWidget,
  Empty,
  HEAD_H,
  Label,
  LINE_H,
  Line,
  MiniWeather,
  startOfLocalDay,
  T,
  TIME_W,
  who,
  z,
} from "../kit";
import { withRow } from "../people";
import { allocateRows, type BoardItem, type BoardLane, boardOf } from "../render/board";
import type { Strings } from "../render/i18n";
import { calendar } from "../sources/calendar";
import { weather } from "../sources/weather";

const NAME_COL = 172;
const LANE_PAD = 10;
const LANE_RULE = 2;
/** In a narrower box than this, two days don't fit beside the names. */
const NARROW = 640;

/** One row per person, today and tomorrow side by side. Or, compact, a list for each day. */
export const people = defineWidget({
  type: "people",
  name: "Everyone's day",
  group: "Family",
  description:
    "One row per person with today and tomorrow side by side. Reminders (all-day events, titles starting with '!', notes for a person) are in bold.",
  options: {
    who: who("the days"),
    compact: z
      .boolean()
      .default(false)
      .describe("A plain list for each day, with only those who have something to do. A narrow box always gets it.")
      .meta({ title: "Compact" }),
  },
  requires: (config) => (withRow(config.people).length > 0 || config.calendars.length > 0 ? undefined : "add people or a calendar"),
  uses: () => ({ calendar: calendar(), weather: weather() }),
  row: { height: 420 },
  words: {
    en: { free: "Nothing planned" },
    sv: { free: "Inget planerat" },
    nb: { free: "Ingenting planlagt" },
    de: { free: "Nichts geplant" },
  },
  render({ options, data, rect, ctx, t }) {
    const { config } = ctx;
    const board = boardOf(ctx, data.calendar, options.who);
    const gap = 40;
    const dayCol = Math.floor((rect.w - NAME_COL - gap) / 2);
    const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
    const short = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", month: "short", timeZone: config.timezone });
    const date = short.format(startOfLocalDay(board.tomorrow, config.timezone)).replace(/\./g, "");
    const tomorrowW = data.weather?.days.find((d) => d.date === board.tomorrow);

    if (options.compact || rect.w < NARROW) {
      const lines = (day: "today" | "tomorrow") =>
        board.lanes.flatMap((l) => l[day].map((item, i): ListLine => ({ item, lane: i === 0 ? l.lane : undefined })));
      const days = [
        { title: capitalize(rel.format(0, "day")), lines: lines("today") },
        { title: capitalize(rel.format(1, "day")), date, lines: lines("tomorrow") },
      ];
      const beside = rect.w >= NARROW;
      const w = beside ? Math.floor((rect.w - gap) / 2) : rect.w;
      const fits = (h: number) => Math.max(1, Math.floor((h - LIST_HEAD_H) / LIST_LINE_H));
      const wants = (d: { lines: ListLine[] }) => LIST_HEAD_H + Math.max(1, d.lines.length) * LIST_LINE_H;
      // Below each other: today takes what it needs, as long as tomorrow keeps a line or two.
      const least = LIST_HEAD_H + 2 * LIST_LINE_H;
      const first = beside ? rect.h : Math.min(wants(days[0]) + LIST_GAP, Math.max(least, rect.h - least));
      return (
        <div style={{ display: "flex", flexDirection: beside ? "row" : "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
          <DayList {...days[0]} rows={fits(first)} width={w} height={first} right={beside ? gap : 0} t={t} />
          <DayList
            {...days[1]}
            rows={fits(beside ? rect.h : rect.h - first)}
            width={w}
            height={beside ? rect.h : rect.h - first}
            right={0}
            t={t}
          />
        </div>
      );
    }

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
          <div style={{ display: "flex", width: dayCol, justifyContent: "space-between", alignItems: "center", alignSelf: "flex-start" }}>
            <div style={{ display: "flex", fontSize: T.small, whiteSpace: "nowrap" }}>
              <div style={{ fontWeight: 600 }}>{capitalize(rel.format(1, "day"))}</div>
              <div style={{ fontWeight: 400, marginLeft: 12 }}>{date}</div>
            </div>
            {tomorrowW && dayCol >= 420 ? (
              // The icon is higher than the line: it reaches out above and below, so that the text alone sets the height.
              <div style={{ display: "flex", height: 40, marginTop: -10, marginBottom: -10 }}>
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

const LIST_HEAD_H = 52;
const LIST_LINE_H = 42;
const LIST_GAP = 18;
const LIST_NAME_W = 140;

interface ListLine {
  /** On a person's first line only. */
  lane?: BoardLane["lane"];
  item: BoardItem;
}

/** What everyone does on one day, a line each. */
function DayList({
  title,
  date,
  lines,
  rows,
  width,
  height,
  right,
  t,
}: {
  title: string;
  date?: string;
  lines: ListLine[];
  rows: number;
  width: number;
  height: number;
  right: number;
  t: Strings & { free: string };
}) {
  const shown = lines.length > rows ? lines.slice(0, rows - 1) : lines;
  return (
    <div style={{ display: "flex", flexDirection: "column", width, height, marginRight: right, flexShrink: 0 }}>
      <div
        style={{
          display: "flex",
          height: LIST_HEAD_H - 8,
          marginBottom: 8,
          flexShrink: 0,
          borderBottom: `${LANE_RULE}px solid ${Color.black}`,
        }}
      >
        <Label text={title} />
        <div style={{ fontSize: T.small, fontWeight: 400, marginLeft: 12, whiteSpace: "nowrap" }}>{date ?? ""}</div>
      </div>
      {lines.length === 0 ? <Empty text={t.free} /> : null}
      {shown.map(({ lane, item }) => (
        <div style={{ display: "flex", alignItems: "center", height: LIST_LINE_H, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", width: LIST_NAME_W, flexShrink: 0 }}>
            {lane ? <Dot color={lane.color} size={18} /> : null}
            {lane ? (
              <div style={{ display: "flex", width: LIST_NAME_W - 40, marginLeft: 12 }}>
                <Line text={lane.name} weight={600} />
              </div>
            ) : null}
          </div>
          <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, width: 0 }}>
            <ItemRow item={item} />
          </div>
        </div>
      ))}
      {shown.length < lines.length ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            height: LIST_LINE_H,
            marginLeft: LIST_NAME_W,
            fontSize: T.small,
            fontWeight: 500,
          }}
        >
          {t.more(lines.length - shown.length)}
        </div>
      ) : null}
    </div>
  );
}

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
