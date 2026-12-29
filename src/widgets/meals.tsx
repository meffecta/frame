import { addDays, capitalize, defineWidget, Empty, HEAD_H, heading, Label, LINE_H, Line, T, z } from "../kit";

/** The dinner plan for the coming days. */
export const meals = defineWidget({
  type: "meals",
  name: "Dinner plan",
  group: "Family",
  description: "The dinner plan for the coming days, set by agents through the API.",
  options: {
    title: heading("'Middag' / 'Dinner'"),
    days: z.number().int().min(1).max(7).default(4).describe("How many days to list, starting today."),
  },
  agents: true,
  row: { height: 236 },
  words: {
    en: { heading: "Dinner", none: "No dinners planned" },
    sv: { heading: "Middag", none: "Ingen middag planerad" },
    nb: { heading: "Middag", none: "Ingen middag planlagt" },
    de: { heading: "Abendessen", none: "Kein Abendessen geplant" },
  },
  render({ options, rect, ctx, t }) {
    const { config, today } = ctx;
    const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", timeZone: "UTC" });
    const lines = Math.max(1, Math.floor((rect.h - HEAD_H) / LINE_H));
    const days = Array.from({ length: Math.min(options.days, lines) }, (_, i) => addDays(today, i));
    const any = days.some((d) => ctx.state.meals[d]);
    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
        <Label text={options.title ?? t.heading} />
        {any ? null : <Empty text={t.none} />}
        {any
          ? days.map((d) => (
              <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
                <div style={{ width: 84, flexShrink: 0, fontSize: T.body, fontWeight: 600 }}>
                  {capitalize(fmt.format(new Date(`${d}T12:00:00Z`)).replace(/\./g, ""))}
                </div>
                <Line text={ctx.state.meals[d] ?? "–"} />
              </div>
            ))
          : null}
      </div>
    );
  },
});
