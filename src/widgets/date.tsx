import { align, Color, capitalize, defineWidget, FACTS_H, Facts, isoWeek, T, tight } from "../kit";
import { almanac } from "../sources/almanac";

/** Weekday and date, with the almanac line beneath: week, name day, holiday. */
export const date = defineWidget({
  type: "date",
  name: "Date",
  group: "Day and weather",
  description: "Weekday and date, week number and name day. Red on Sundays and public holidays, as in a Swedish almanac.",
  options: { align: align(["left", "center"], "left") },
  uses: () => ({ almanac: almanac() }),
  row: { height: 256 },
  words: {
    en: { week: "Week", nameDay: "Name day" },
    sv: { week: "Vecka", nameDay: "Namnsdag" },
    nb: { week: "Uke", nameDay: "Navnedag" },
    de: { week: "KW", nameDay: "Namenstag" },
  },
  render({ options, data, rect, ctx, t }) {
    const { config, today, now } = ctx;
    const day = data.almanac?.days[today];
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
    const align = options.align === "center" ? "center" : "flex-start";
    // Two lines when there is height for them, or when one would be small. Otherwise one.
    const room = rect.h - FACTS_H;
    const two = room >= 140 || (room >= 90 && rect.w < 440);
    const lines = two ? [capitalize(weekday), date] : [`${capitalize(weekday)} ${date}`];
    const longest = Math.max(...lines.map((l) => l.length));
    const size = Math.min(T.display, Math.floor(two ? room / 2 : room), Math.floor(rect.w / (longest * 0.55)));
    return (
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align, justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: align, color: red ? Color.red : Color.black }}>
          {lines.map((line, i) => (
            <div
              style={{
                fontSize: size,
                fontWeight: i === 0 ? 600 : 400,
                lineHeight: 1,
                letterSpacing: tight(size, 0.035, ctx),
                whiteSpace: "nowrap",
              }}
            >
              {line}
            </div>
          ))}
        </div>
        <Facts facts={facts} width={rect.w} />
      </div>
    );
  },
});
