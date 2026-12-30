import { capitalize, defineWidget, Empty, FROM, Line, T, tight, z } from "../kit";

/** Days left to an occasion, as one large number: the one it is set to, or else the nearest. */
export const countdown = defineWidget({
  type: "countdown",
  name: "Countdown",
  group: "Family",
  description: "Days left to an occasion under Content: one you choose, or the nearest.",
  options: {
    occasion: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .optional()
      .describe("Which one. Without it: the nearest.")
      .meta({ title: "Occasion", [FROM]: "countdowns" }),
    max: z
      .number()
      .int()
      .min(1)
      .max(4)
      .default(1)
      .describe("How many, when none is chosen: the nearest one large, the rest as lines under it.")
      .meta({ title: "At most" }),
  },
  agents: true,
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
    const { occasion, max } = options;
    const list = occasion ? ctx.state.countdowns.filter((c) => c.id === occasion) : ctx.state.countdowns.slice(0, max);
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
