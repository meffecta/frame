import { Color } from "../../device/spec";
import { addDays } from "../../time";
import { capitalize, Empty, HEAD_H, Label, LINE_H, Line, num, svgUri, T, type WidgetProps } from "./ui";

/** Notes for everyone, set through the API. */
export function Notes({ opts, rect, ctx }: WidgetProps<"notes">) {
  const lineH = 36;
  const perLine = Math.max(8, Math.floor((rect.w - 34) / (T.small * 0.5)));
  let room = Math.floor((rect.h - HEAD_H) / lineH);
  const shown: { text: string; lines: number }[] = [];
  for (const note of ctx.notes.slice(0, opts.max)) {
    const lines = Math.min(2, Math.ceil(note.text.length / perLine));
    if (lines > room) break;
    room -= lines;
    shown.push({ text: note.text, lines });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
      <Label text={opts.title ?? ctx.t.notes} ctx={ctx} />
      {ctx.notes.length === 0 ? <Empty text={ctx.t.noNotes} /> : null}
      {shown.map((n) => (
        <div style={{ display: "flex", alignItems: "flex-start", height: n.lines * lineH, overflow: "hidden" }}>
          <div
            style={{
              width: 16,
              height: 16,
              marginTop: 9,
              marginRight: 14,
              flexShrink: 0,
              backgroundColor: Color.yellow,
              border: `3px solid ${Color.black}`,
            }}
          />
          <div style={{ flexGrow: 1, width: 0, fontSize: T.small + 2, fontWeight: 400, lineHeight: `${lineH}px` }}>{n.text}</div>
        </div>
      ))}
    </div>
  );
}

/** A named list, in one or two columns of tick boxes. */
export function List({ opts, rect, ctx }: WidgetProps<"list">) {
  const { t } = ctx;
  const list = ctx.state.lists[opts.list];
  const title = opts.title ?? list?.title ?? (opts.list === "shopping" ? t.shopping : capitalize(opts.list.replace(/-/g, " ")));
  const items = list?.items ?? [];
  const lineH = 40;
  const cols = rect.w >= 520 ? 2 : 1;
  const rows = Math.max(1, Math.floor((rect.h - HEAD_H) / lineH));
  const room = rows * cols;
  const shown = items.length > room ? items.slice(0, room - 1) : items;
  const more = items.length - shown.length;
  const cells = [...shown.map((text) => ({ text, more: false })), ...(more > 0 ? [{ text: t.more(more), more: true }] : [])];
  const columns = Array.from({ length: cols }, (_, c) => cells.slice(c * rows, (c + 1) * rows));
  return (
    <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
      <Label text={title} ctx={ctx} />
      {items.length === 0 ? <Empty text={t.emptyList} /> : null}
      <div style={{ display: "flex" }}>
        {columns.map((col, c) => (
          <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexBasis: 0, marginLeft: c === 0 ? 0 : 20 }}>
            {col.map((cell) => (
              <div style={{ display: "flex", alignItems: "center", height: lineH }}>
                {cell.more ? null : (
                  <div
                    style={{ width: 20, height: 20, marginRight: 14, flexShrink: 0, border: `3px solid ${Color.black}`, borderRadius: 4 }}
                  />
                )}
                <Line text={cell.text} size={T.small + 2} weight={cell.more ? 500 : 400} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The dinner plan for the coming days. */
export function Meals({ opts, rect, ctx }: WidgetProps<"meals">) {
  const { config, t, today } = ctx;
  const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", timeZone: "UTC" });
  const lines = Math.max(1, Math.floor((rect.h - HEAD_H) / LINE_H));
  const days = Array.from({ length: Math.min(opts.days, lines) }, (_, i) => addDays(today, i));
  const any = days.some((d) => ctx.state.meals[d]);
  return (
    <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
      <Label text={opts.title ?? t.meals} ctx={ctx} />
      {any ? null : <Empty text={t.noMeals} />}
      {any
        ? days.map((d) => (
            <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
              <div style={{ width: 70, flexShrink: 0, fontSize: T.time, fontWeight: 600, color: d === today ? ctx.accent : Color.black }}>
                {capitalize(fmt.format(new Date(`${d}T12:00:00Z`)).replace(/\./g, ""))}
              </div>
              <Line text={ctx.state.meals[d] ?? "–"} />
            </div>
          ))
        : null}
    </div>
  );
}

/** Days left to the next occasion, as one large number. */
export function Countdown({ opts, rect, ctx }: WidgetProps<"countdown">) {
  const { t, today, config } = ctx;
  const days = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const list = ctx.state.countdowns.slice(0, opts.max);
  if (list.length === 0) return <Empty text={t.noCountdown} />;
  const [first, ...rest] = list;
  const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
  const big = Math.min(120, rect.h - (rest.length > 0 ? rest.length * 36 + 12 : 0));
  return (
    <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden", justifyContent: "center" }}>
      <div style={{ display: "flex", alignItems: "center", height: big }}>
        {days(first.date) > 0 ? (
          <div style={{ fontSize: big, fontWeight: 400, lineHeight: 1, letterSpacing: -3, color: ctx.accent, marginRight: 20 }}>
            {String(days(first.date))}
          </div>
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, width: 0 }}>
          <div style={{ fontSize: T.small, fontWeight: 400 }}>
            {days(first.date) > 0 ? t.daysUntil(days(first.date)) : capitalize(rel.format(0, "day"))}
          </div>
          <div style={{ display: "flex" }}>
            <Line text={first.title} size={38} weight={600} />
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
}

/** Today's spot price per hour: the cheapest quarter of the day in green, the dearest in red. */
export function Electricity({ opts, rect, ctx }: WidgetProps<"electricity">) {
  const { t, config } = ctx;
  // Yesterday's prices (a stale fallback) are not today's: show nothing then.
  const data = ctx.data.electricity?.data.date === ctx.today ? ctx.data.electricity.data : undefined;
  const title = opts.title ?? t.electricity;
  if (!data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h }}>
        <Label text={title} ctx={ctx} />
        <Empty text={config.electricityArea ? t.noPrices : "ELECTRICITY_AREA"} />
      </div>
    );
  }
  const { w } = rect;
  const axisH = 30;
  const chartH = Math.max(30, rect.h - HEAD_H - axisH);
  const sorted = [...data.hours].sort((a, b) => a - b);
  const cheap = sorted[5];
  const dear = sorted[18];
  const max = Math.max(1, sorted[23]);
  const slot = w / 24;
  const barW = Math.max(4, Math.round(slot * 0.66));
  const bars = data.hours
    .map((p, i) => {
      const bh = Math.max(4, Math.round((Math.max(0, p) / max) * chartH));
      const fill = p <= cheap ? Color.green : p >= dear ? Color.red : Color.black;
      return `<rect x="${Math.round(slot * i + (slot - barW) / 2)}" y="${chartH - bh}" width="${barW}" height="${bh}" fill="${fill}"/>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${chartH}" viewBox="0 0 ${w} ${chartH}" shape-rendering="crispEdges">${bars}</svg>`;
  return (
    <div style={{ display: "flex", flexDirection: "column", width: w, height: rect.h, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", height: HEAD_H }}>
        <Label text={`${title} ${data.area}`} ctx={ctx} />
        <div
          style={{ fontSize: T.label, fontWeight: 400, whiteSpace: "nowrap" }}
        >{`${num(sorted[0], config.locale, 0)}–${num(sorted[23], config.locale, 0)} öre/kWh`}</div>
      </div>
      <img alt="" src={svgUri(svg)} width={w} height={chartH} />
      <div style={{ display: "flex", height: axisH, alignItems: "flex-end" }}>
        {[0, 6, 12, 18].map((hour) => (
          <div style={{ width: slot * 6, fontSize: 20, fontWeight: 400, lineHeight: 1 }}>{String(hour).padStart(2, "0")}</div>
        ))}
      </div>
    </div>
  );
}

/** A fixed line of text. */
export function Text({ opts, ctx }: WidgetProps<"text">) {
  const justify = opts.align === "center" ? "center" : opts.align === "right" ? "flex-end" : "flex-start";
  return (
    <div style={{ display: "flex", flexGrow: 1, alignItems: "center", justifyContent: justify }}>
      <div
        style={{
          fontSize: opts.size,
          fontWeight: opts.weight,
          color: opts.color === "black" ? Color.black : Color[opts.color],
          fontFamily: ctx.font,
        }}
      >
        {opts.text}
      </div>
    </div>
  );
}
