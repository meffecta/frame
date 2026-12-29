import { capitalize, defineWidget, Empty, Line, T, tight, z } from "../kit";

/** Days left to an occasion, as one large number: the one in its options, or else the next ones that agents have set. */
export const countdown = defineWidget({
  type: "countdown",
  name: "Countdown",
  group: "Family",
  description: "Days left to a date you choose. Without a date: to the next occasions set through the API.",
  options: {
    title: z
      .string()
      .max(40)
      .optional()
      .describe("What happens that day. Without it, the date is written out.")
      .meta({ title: "Occasion" }),
    date: z.iso.date().optional().describe("The day to count down to.").meta({ title: "Date" }),
    max: z
      .number()
      .int()
      .min(1)
      .max(4)
      .default(1)
      .describe("How many of those set through the API, when no date is chosen: the nearest one large, the rest as lines under it.")
      .meta({ title: "At most" }),
  },
  row: { height: 190 },
  words: {
    en: { until: (days: number) => (days === 1 ? "day until" : "days until"), none: "Nothing to count down to" },
    sv: { until: (days) => (days === 1 ? "dag till" : "dagar till"), none: "Inget att räkna ned till" },
    nb: { until: (days) => (days === 1 ? "dag til" : "dager til"), none: "Ingenting å telle ned til" },
    de: { until: (days) => (days === 1 ? "Tag bis" : "Tage bis"), none: "Kein Countdown" },
  },
  render({ options, rect, ctx, t }) {
    const { today, config } = ctx;
    const days = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    const written = (date: string) =>
      new Intl.DateTimeFormat(config.locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(date));
    const { date } = options;
    const own = date ? [{ title: options.title?.trim() || written(date), date }] : undefined;
    const list = own ? own.filter((c) => c.date >= today) : ctx.state.countdowns.slice(0, options.max);
    if (list.length === 0) return <Empty text={t.none} />;
    const [first, ...rest] = list;
    const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
    const big = Math.min(120, rect.h - (rest.length > 0 ? rest.length * 36 + 12 : 0));
    return (
      <div
        style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden", justifyContent: "center" }}
      >
        <div style={{ display: "flex", alignItems: "center", height: big }}>
          {days(first.date) > 0 ? (
            <div
              style={{
                fontSize: big,
                fontWeight: 500,
                lineHeight: 1,
                letterSpacing: tight(big, 0.05, ctx),
                color: ctx.accent,
                marginRight: 20,
              }}
            >
              {String(days(first.date))}
            </div>
          ) : null}
          <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, width: 0 }}>
            <div style={{ fontSize: T.small, fontWeight: 400 }}>
              {days(first.date) > 0 ? t.until(days(first.date)) : capitalize(rel.format(0, "day"))}
            </div>
            <div style={{ display: "flex" }}>
              <Line text={first.title} weight={600} />
            </div>
          </div>
        </div>
        {rest.map((c) => (
          <div style={{ display: "flex", alignItems: "center", height: 36 }}>
            <div style={{ width: 56, flexShrink: 0, fontSize: T.small, fontWeight: 600, color: ctx.accent }}>{String(days(c.date))}</div>
            <Line text={c.title} size={T.small} />
          </div>
        ))}
      </div>
    );
  },
});
