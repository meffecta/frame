import { sunAltitude } from "../astro";
import { Color, clock, defineWidget, Empty, localParts, svgUri, T, temp } from "../kit";
import { sunTimes } from "../kit/sun";
import { weather } from "../sources/weather";

const LINE = 14;
const HOUR = 3_600_000;

/**
 * The next 12 hours as one line through the board: blue while the sun is up,
 * black while it is down. Temperatures stand on it and hours hang under it,
 * with the time of the change in bold where the colour changes.
 */
export const dayline = defineWidget({
  type: "dayline",
  name: "Day line",
  group: "Day and weather",
  description:
    "The next 12 hours as a thin line, blue while the sun is up and black while it is down, with a temperature every two hours, or three where it is narrow. Best as a full-width row with bleed.",
  options: {},
  needs: () => ({ weather: weather() }),
  row: { height: 150, bleed: true },
  render({ data, rect, ctx, t }) {
    const { hours } = data.weather;
    if (hours.length < 2) return <Empty text={t.nothing} />;
    const { location, timezone } = ctx.config;
    const { w, h } = rect;
    // Edge to edge, the first hour lines up with the text above and below.
    const inset = rect.x === 0 ? ctx.layout.margin : 0;
    const slot = (w - 2 * inset) / hours.length;
    const start = Date.parse(hours[0].time);
    const x = (time: number) => Math.round(inset + ((time - start) / HOUR) * slot);

    const sun = sunTimes(ctx);
    const turns = [
      { at: sun?.day.sunrise, up: true },
      { at: sun?.day.sunset, up: false },
      { at: sun?.tomorrow.sunrise, up: true },
      { at: sun?.tomorrow.sunset, up: false },
    ].flatMap(({ at, up }) => {
      const hour = at ? (at.getTime() - start) / HOUR : -1;
      return at && hour > 0 && hour < hours.length - 0.5 ? [{ at, up, x: x(at.getTime()) }] : [];
    });
    const upAtStart = !location || (turns.length > 0 ? !turns[0].up : sunAltitude(new Date(start), location.lat, location.lon) > 0);

    // Whole pixels: figures above, the line, hours under it.
    const under = T.small + 14;
    const top = h - under - LINE;
    const fields = [{ x: 0, up: upAtStart }, ...turns].map(
      (f, i) => `<rect x="${f.x}" y="0" width="${(turns[i]?.x ?? w) - f.x}" height="${LINE}" fill="${f.up ? Color.blue : Color.black}"/>`,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${LINE}" viewBox="0 0 ${w} ${LINE}" shape-rendering="crispEdges">${fields.join("")}</svg>`;

    const step = slot * 2 < 110 ? 3 : 2;
    const marks = hours.filter((_, i) => i % step === 0).map((p) => ({ ...p, x: x(Date.parse(p.time)) }));
    const size = Math.min(52, Math.round((top - 14) * 0.9));
    const label = { position: "absolute" as const, top: h - T.small, fontSize: T.small, lineHeight: 1 };
    return (
      <div style={{ display: "flex", position: "relative", width: w, height: h }}>
        {marks.map((p) => (
          <div style={{ position: "absolute", left: p.x, top: top - 14 - size, fontSize: size, fontWeight: 500, lineHeight: 1 }}>
            {temp(p.temp)}
          </div>
        ))}
        <img alt="" src={svgUri(svg)} width={w} height={LINE} style={{ position: "absolute", left: 0, top }} />
        {marks.map((p) =>
          // An hour gives way to the time of the change when they would touch.
          turns.some((s) => p.x > s.x - 48 && p.x < s.x + 92) ? null : (
            <div style={{ ...label, left: p.x, fontWeight: 400 }}>
              {String(localParts(new Date(p.time), timezone).hour).padStart(2, "0")}
            </div>
          ),
        )}
        {turns.map((s) => (
          <div style={{ ...label, left: s.x, fontWeight: 600 }}>{clock(s.at, ctx)}</div>
        ))}
      </div>
    );
  },
});
