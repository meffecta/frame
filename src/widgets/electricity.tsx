import { Color, defineWidget, HEAD_H, heading, Label, num, svgUri, T } from "../kit";
import { electricity as spotPrices } from "../sources/electricity";

/** Today's spot price per hour: the cheapest quarter of the day in green. */
export const electricity = defineWidget({
  type: "electricity",
  name: "Electricity price",
  group: "Home",
  description: "Today's electricity spot price per hour, with the cheapest hours in green. Needs ELECTRICITY_AREA.",
  options: { title: heading("'Elpris' / 'Electricity'") },
  needs: () => ({ prices: spotPrices() }),
  row: { height: 160 },
  words: { en: { heading: "Electricity" }, sv: { heading: "Elpris" }, nb: { heading: "Strømpris" }, de: { heading: "Strompreis" } },
  render({ options, data: { prices }, rect, ctx, t }) {
    const { config } = ctx;
    const title = options.title ?? t.heading;
    const { w } = rect;
    const axisH = 30;
    const chartH = Math.max(30, rect.h - HEAD_H - axisH);
    const sorted = [...prices.hours].sort((a, b) => a - b);
    const cheap = sorted[5];
    const max = Math.max(1, sorted[23]);
    const slot = w / 24;
    const barW = Math.max(4, Math.round(slot * 0.66));
    const bars = prices.hours
      .map((p, i) => {
        const bh = Math.max(4, Math.round((Math.max(0, p) / max) * chartH));
        const fill = p <= cheap ? Color.green : Color.black;
        return `<rect x="${Math.round(slot * i + (slot - barW) / 2)}" y="${chartH - bh}" width="${barW}" height="${bh}" fill="${fill}"/>`;
      })
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${chartH}" viewBox="0 0 ${w} ${chartH}" shape-rendering="crispEdges">${bars}</svg>`;
    return (
      <div style={{ display: "flex", flexDirection: "column", width: w, height: rect.h, overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", height: HEAD_H }}>
          <Label text={`${title} ${prices.area}`} />
          <div
            style={{ fontSize: T.small, fontWeight: 400, whiteSpace: "nowrap" }}
          >{`${num(sorted[0], config.locale, 0)}–${num(sorted[23], config.locale, 0)} öre/kWh`}</div>
        </div>
        <img alt="" src={svgUri(svg)} width={w} height={chartH} />
        <div style={{ display: "flex", height: axisH, alignItems: "flex-end" }}>
          {[0, 6, 12, 18].map((hour) => (
            <div style={{ width: slot * 6, fontSize: 22, fontWeight: 400, lineHeight: 1 }}>{String(hour).padStart(2, "0")}</div>
          ))}
        </div>
      </div>
    );
  },
});
