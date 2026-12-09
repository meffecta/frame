import { Color } from "../../device/spec";
import { EVERYONE } from "../../people";
import { isoWeek, startOfLocalDay } from "../../time";
import { allocateRows, type BoardItem, type BoardLane, type UpcomingItem } from "../board";
import type { RenderContext } from "../context";
import { capitalize, Dot, Empty, HEAD_H, Label, LINE_H, Line, Marker, MiniWeather, T, type WidgetProps } from "./ui";

/** Weekday and date, with the almanac line beneath: week, name day, holiday. */
export function DateHeading({ opts, ctx }: WidgetProps<"date">) {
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
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align }}>
      <div
        style={{
          fontSize: 68,
          fontWeight: 500,
          lineHeight: 1,
          letterSpacing: -1.5,
          whiteSpace: "nowrap",
          color: red ? Color.red : Color.black,
        }}
      >
        {`${capitalize(weekday)} ${date}`}
      </div>
      <div style={{ display: "flex", marginTop: 12, fontSize: T.small, fontWeight: 400, whiteSpace: "nowrap" }}>
        {facts.map((f, i) => (
          <div style={{ marginLeft: i === 0 ? 0 : 30, fontWeight: i === 0 ? 600 : 400 }}>{f}</div>
        ))}
      </div>
    </div>
  );
}

const NAME_COL = 196;
const LANE_PAD = 9;
const LANE_RULE = 2;

/** One row per person, today and tomorrow side by side. */
export function People({ rect, ctx }: WidgetProps<"people">) {
  const { board, config, t } = ctx;
  if (!board) return <Empty text={t.noEvents} />;
  const gap = ctx.layout.gap;
  const dayCol = Math.floor((rect.w - NAME_COL - gap) / 2);
  const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
  const short = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", month: "short", timeZone: config.timezone });
  const tomorrowW = ctx.weather?.days.find((d) => d.date === board.tomorrow);

  const overhead = 2 * LANE_PAD + LANE_RULE;
  const needs = board.lanes.map((l) => Math.max(1, l.today.length, l.tomorrow.length));
  const rows = allocateRows(needs, rect.h - HEAD_H, LINE_H, overhead, 0);
  // Spare height goes into the rows as air, up to a point.
  const used = rows.reduce((sum, r) => sum + overhead + r * LINE_H, 0);
  const air = Math.max(0, Math.min(12, Math.floor((rect.h - HEAD_H - used) / (2 * Math.max(1, rows.length)))));

  return (
    <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
      <div style={{ display: "flex", height: HEAD_H, flexShrink: 0 }}>
        <div style={{ width: NAME_COL, flexShrink: 0 }} />
        <div style={{ display: "flex", width: dayCol, marginRight: gap }}>
          <Label text={rel.format(0, "day")} ctx={ctx} color={ctx.accent} />
        </div>
        <div style={{ display: "flex", width: dayCol - gap, justifyContent: "space-between" }}>
          <div style={{ display: "flex" }}>
            <Label text={rel.format(1, "day")} ctx={ctx} />
            <div style={{ fontSize: T.label, fontWeight: 400, marginLeft: 14, whiteSpace: "nowrap" }}>
              {short.format(startOfLocalDay(board.tomorrow, config.timezone)).replace(/\./g, "")}
            </div>
          </div>
          {tomorrowW && dayCol >= 420 ? (
            <div style={{ display: "flex", marginTop: -8 }}>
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
          <Marker name={lane.lane.name} color={lane.lane.color} ring={lane.lane.id === EVERYONE} />
          <div style={{ fontSize: T.body, fontWeight: 600, marginLeft: 14, whiteSpace: "nowrap" }}>{lane.lane.name}</div>
        </div>
        <Cell items={lane.today} rows={rows} width={dayCol} marginRight={gap} ctx={ctx} />
        <Cell items={lane.tomorrow} rows={rows} width={dayCol - gap} marginRight={0} ctx={ctx} />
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

/** An event line. Reminders are run over with a yellow highlighter. */
function ItemRow({ item }: { item: BoardItem }) {
  return (
    <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
      {item.time ? <div style={{ width: 78, flexShrink: 0, fontSize: T.time, fontWeight: 600 }}>{item.time}</div> : null}
      {item.reminder ? (
        <div style={{ display: "flex", flexGrow: 1, width: 0 }}>
          <div
            style={{
              maxWidth: "100%",
              padding: "1px 10px 3px",
              marginLeft: item.time ? 0 : -10,
              backgroundColor: Color.yellow,
              fontSize: T.body,
              fontWeight: 500,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {item.title}
          </div>
        </div>
      ) : (
        <Line text={item.title} />
      )}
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
      <Label text={opts.title ?? t.upcoming} ctx={ctx} />
      {days.length === 0 ? <Empty text={t.noEvents} /> : null}
      {days.map((d) => {
        const w = opts.weather ? ctx.weather?.days.find((x) => x.date === d.date) : undefined;
        return (
          <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
            <div
              style={{
                width: 96,
                flexShrink: 0,
                fontSize: T.time,
                fontWeight: 600,
                color: ctx.almanac[d.date]?.red ? Color.red : Color.black,
              }}
            >
              {capitalize(fmt.format(startOfLocalDay(d.date, config.timezone)).replace(/\./g, ""))}
            </div>
            <div style={{ display: "flex", alignItems: "center", flexGrow: 1, width: 0, overflow: "hidden", whiteSpace: "nowrap" }}>
              {fit(d.items, rect.w - 96 - (w ? 170 : 0)).map((item, _i, all) => (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    marginRight: 22,
                    ...(all.length === 1 ? { flexGrow: 1, width: 0 } : { flexShrink: 0 }),
                  }}
                >
                  {item.lane ? <Dot color={item.lane.color} /> : null}
                  {item.time ? <div style={{ fontSize: T.small, fontWeight: 600, marginLeft: 8, flexShrink: 0 }}>{item.time}</div> : null}
                  {all.length === 1 ? (
                    <div style={{ display: "flex", flexGrow: 1, width: 0, marginLeft: 8 }}>
                      <Line text={item.title} size={T.small + 2} weight={item.reminder ? 600 : 400} />
                    </div>
                  ) : (
                    <div style={{ fontSize: T.small + 2, fontWeight: item.reminder ? 600 : 400, marginLeft: item.lane ? 8 : 0 }}>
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
  const fixed = (i: UpcomingItem) => 22 + (i.time ? 76 : 0) + 22;
  const char = (i: UpcomingItem) => (i.reminder ? 14 : 13);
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
