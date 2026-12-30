import {
  Color,
  capitalize,
  Dot,
  defineWidget,
  Empty,
  HEAD_H,
  heading,
  Label,
  LINE_H,
  Line,
  MiniWeather,
  startOfLocalDay,
  T,
  who,
  z,
} from "../kit";
import { boardOf, type UpcomingItem } from "../render/board";
import { almanac } from "../sources/almanac";
import { calendar } from "../sources/calendar";
import { weather } from "../sources/weather";

/** The days after tomorrow, one line each. */
export const upcoming = defineWidget({
  type: "upcoming",
  name: "Coming up",
  group: "Family",
  description: "The days after tomorrow, one line each.",
  options: {
    who: who("what is coming up"),
    title: heading("'Kommande' / 'Coming up'"),
    weather: z.boolean().default(true).describe("Show each day's forecast next to the date."),
  },
  needs: () => ({ calendar: calendar() }),
  uses: (o) => ({ almanac: almanac(), ...(o.weather ? { weather: weather() } : {}) }),
  row: { height: 192 },
  words: { en: { heading: "Coming up" }, sv: { heading: "Kommande" }, nb: { heading: "Kommende" }, de: { heading: "Demnächst" } },
  render({ options, data, rect, ctx, t }) {
    const { config } = ctx;
    const board = boardOf(ctx, data.calendar, options.who);
    const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", timeZone: config.timezone });
    const lines = Math.max(0, Math.floor((rect.h - HEAD_H) / LINE_H));
    const days = board.upcoming.slice(0, lines);
    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
        <Label text={options.title ?? t.heading} />
        {days.length === 0 ? <Empty text={t.noEvents} /> : null}
        {days.map((d) => {
          const w = data.weather?.days.find((x) => x.date === d.date);
          return (
            <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
              <div
                style={{
                  width: 116,
                  flexShrink: 0,
                  fontSize: T.body,
                  fontWeight: 600,
                  color: data.almanac?.days[d.date]?.red ? Color.red : Color.black,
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
  },
});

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
