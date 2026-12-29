import { Color } from "../../device/spec";
import { isoWeek, startOfLocalDay } from "../../time";
import { allocateRows, type BoardItem, type BoardLane, type UpcomingItem } from "../board";
import type { RenderContext } from "../context";
import { capitalize, Dot, Empty, FACTS_H, Facts, HEAD_H, Label, LINE_H, Line, MiniWeather, T, TIME_W, type WidgetProps } from "./ui";

/** Weekday and date, with the almanac line beneath: week, name day, holiday. */
export function DateHeading({ opts, rect, ctx }: WidgetProps<"date">) {
  const { config, t, today, now } = ctx;
  const day = ctx.almanac[today];
  const weekday = new Intl.DateTimeFormat(config.locale, { weekday: "long", timeZone: config.timezone }).format(now);
  const date = new Intl.DateTimeFormat(config.locale, { day: "numeric", month: "long", timeZone: config.timezone }).format(now);
  const sunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0;
  const red = day?.red ?? sunday;
  const facts = [
    `${t.week} ${isoWeek(today)}`,
    ...(day?.holiday ? [day.holiday] : []),
    ...(day && day.names.length > 0 ? [`${t.nameDay} ${day.names.join(", ")}`] : []),
    ...(day?.flagDay && day.flagDay !== day.holiday ? [day.flagDay] : []),
  ];
  const align = opts.align === "center" ? "center" : "flex-start";
  // Two lines when there is height for them, otherwise one.
  const room = rect.h - FACTS_H;
  const two = room >= 140;
  const lines = two ? [capitalize(weekday), date] : [`${capitalize(weekday)} ${date}`];
  const longest = Math.max(...lines.map((l) => l.length));
  const size = Math.min(T.display, Math.floor(two ? room / 2 : room), Math.floor(rect.w / (longest * 0.55)));
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align, justifyContent: "space-between" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: align, color: red ? Color.red : Color.black }}>
        {lines.map((line, i) => (
          <div
            style={{ fontSize: size, fontWeight: i === 0 ? 600 : 400, lineHeight: 1, letterSpacing: -size * 0.035, whiteSpace: "nowrap" }}
          >
            {line}
          </div>
        ))}
      </div>
      <Facts facts={facts} width={rect.w} />
    </div>
  );
}

const NAME_COL = 172;
const LANE_PAD = 10;
const LANE_RULE = 2;

/** One row per person, today and tomorrow side by side. */
export function People({ rect, ctx }: WidgetProps<"people">) {
  const { board, config, t } = ctx;
  if (!board) return <Empty text={t.noEvents} />;
  const gap = 40;
  const dayCol = Math.floor((rect.w - NAME_COL - gap) / 2);
  const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
  const short = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", month: "short", timeZone: config.timezone });
  const tomorrowW = ctx.weather?.days.find((d) => d.date === board.tomorrow);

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
        <LaneRow lane={lane} rows={rows[i]} dayCol={dayCol} gap={gap} pad={LANE_PAD + air} ctx={ctx} />
      ))}
    </div>
  );
}

function LaneRow({
  lane,
  rows,
  dayCol,
  gap,
  pad,
  ctx,
}: {
  lane: BoardLane;
  rows: number;
  dayCol: number;
  gap: number;
  pad: number;
  ctx: RenderContext;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
      <div style={{ height: LANE_RULE, backgroundColor: Color.black, width: "100%" }} />
      <div style={{ display: "flex", paddingTop: pad, paddingBottom: pad, height: 2 * pad + rows * LINE_H }}>
        <div style={{ display: "flex", alignItems: "center", width: NAME_COL, height: LINE_H, flexShrink: 0 }}>
          <Dot color={lane.lane.color} size={20} />
          <div style={{ fontSize: T.body, fontWeight: 600, marginLeft: 16, whiteSpace: "nowrap" }}>{lane.lane.name}</div>
        </div>
        <Cell items={lane.today} rows={rows} width={dayCol} marginRight={gap} ctx={ctx} />
        <Cell items={lane.tomorrow} rows={rows} width={dayCol} marginRight={0} ctx={ctx} />
      </div>
    </div>
  );
}

function Cell({
  items,
  rows,
  width,
  marginRight,
  ctx,
}: {
  items: BoardItem[];
  rows: number;
  width: number;
  marginRight: number;
  ctx: RenderContext;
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
          {ctx.t.more(items.length - shown.length)}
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

/** The days after tomorrow, one line each. */
export function Upcoming({ opts, rect, ctx }: WidgetProps<"upcoming">) {
  const { board, config, t } = ctx;
  const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", timeZone: config.timezone });
  const lines = Math.max(0, Math.floor((rect.h - HEAD_H) / LINE_H));
  const days = (board?.upcoming ?? []).slice(0, lines);
  return (
    <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
      <Label text={opts.title ?? t.upcoming} />
      {days.length === 0 ? <Empty text={t.noEvents} /> : null}
      {days.map((d) => {
        const w = opts.weather ? ctx.weather?.days.find((x) => x.date === d.date) : undefined;
        return (
          <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
            <div
              style={{
                width: 116,
                flexShrink: 0,
                fontSize: T.body,
                fontWeight: 600,
                color: ctx.almanac[d.date]?.red ? Color.red : Color.black,
              }}
            >
              {capitalize(fmt.format(startOfLocalDay(d.date, config.timezone)).replace(/\./g, ""))}
            </div>
            <div style={{ display: "flex", alignItems: "center", flexGrow: 1, width: 0, overflow: "hidden", whiteSpace: "nowrap" }}>
              {fit(d.items, rect.w - 116 - (w ? 172 : 0)).map((item, _i, all) => (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    marginRight: 22,
                    ...(all.length === 1 ? { flexGrow: 1, width: 0 } : { flexShrink: 0 }),
                  }}
                >
                  {item.lane ? <Dot color={item.lane.color} /> : null}
                  {item.time ? <div style={{ fontSize: T.body, fontWeight: 400, marginLeft: 12, flexShrink: 0 }}>{item.time}</div> : null}
                  {all.length === 1 ? (
                    <div style={{ display: "flex", flexGrow: 1, width: 0, marginLeft: 12 }}>
                      <Line text={item.title} size={T.body} weight={item.reminder ? 600 : 400} />
                    </div>
                  ) : (
                    <div style={{ fontSize: T.body, fontWeight: item.reminder ? 600 : 400, marginLeft: item.lane ? 12 : 0 }}>
                      {item.title}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {w ? (
              <div style={{ display: "flex", marginLeft: 12 }}>
                <MiniWeather day={w} size={36} />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The items that fit on one line, by estimated width (text cannot be measured
 * before layout). What does not fit becomes "+2" instead of a cut-off word.
 */
function fit(
  items: UpcomingItem[],
  width: number,
): (Pick<UpcomingItem, "title" | "time" | "reminder"> & { lane?: UpcomingItem["lane"] })[] {
  const fixed = (i: UpcomingItem) => 26 + (i.time ? 88 : 0) + 22;
  const char = (i: UpcomingItem) => (i.reminder ? 16 : 15);
  const est = (i: UpcomingItem) => fixed(i) + i.title.length * char(i);
  const more = 50; // room for "+2"
  const out: UpcomingItem[] = [];
  let used = 0;
  for (const item of items) {
    const rest = items.length - out.length - 1;
    if (out.length > 0 && used + est(item) + (rest > 0 ? more : 0) > width) break;
    out.push(item);
    used += est(item);
  }
  const hidden = items.length - out.length;
  if (hidden === 0) return out;
  // One long item with more behind it: shorten it so "+2" still fits.
  if (out.length === 1 && est(out[0]) + more > width) {
    const chars = Math.max(4, Math.floor((width - more - fixed(out[0])) / char(out[0])) - 1);
    out[0] = { ...out[0], title: `${out[0].title.slice(0, chars).trimEnd()}\u2026` };
  }
  return [...out, { title: `+${hidden}`, reminder: false }];
}
