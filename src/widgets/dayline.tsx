import { sunAltitude } from "../astro";
import { Color, clock, defineWidget, Empty, localParts, svgUri, T, temp } from "../kit";
import { sunTimes } from "../kit/sun";
import { weather } from "../sources/weather";

const LINE = 14;
const HOUR = 3_600_000;
/** Room for a figure, which stands in the middle of it. */
const WIDE = 160;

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
    // Each temperature has as much of the line on both sides, so the first is as far from the left edge as the last from the right.
    const step = (w / hours.length) * 2 < 110 ? 3 : 2;
    const slot = w / (step * Math.ceil(hours.length / step));
    const start = Date.parse(hours[0].time);
    const x = (time: number) => Math.round((step / 2 + (time - start) / HOUR) * slot);

    const sun = sunTimes(ctx);
    const turns = [
      { at: sun?.day.sunrise, up: true },
      { at: sun?.day.sunset, up: false },
      { at: sun?.tomorrow.sunrise, up: true },
      { at: sun?.tomorrow.sunset, up: false },
    ].flatMap(({ at, up }) => {
      const hour = at ? (at.getTime() - start) / HOUR : -1;
      return at && hour > 0 && x(at.getTime()) < w - 40 ? [{ at, up, x: x(at.getTime()) }] : [];
    });
    const upAtStart = !location || (turns.length > 0 ? !turns[0].up : sunAltitude(new Date(start), location.lat, location.lon) > 0);

    // Whole pixels: figures above, the line, hours under it.
    const under = T.small + 14;
    const top = h - under - LINE;
    const fields = [{ x: 0, up: upAtStart }, ...turns].map(
      (f, i) => `<rect x="${f.x}" y="0" width="${(turns[i]?.x ?? w) - f.x}" height="${LINE}" fill="${f.up ? Color.blue : Color.black}"/>`,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${LINE}" viewBox="0 0 ${w} ${LINE}" shape-rendering="crispEdges">${fields.join("")}</svg>`;

    const marks = hours.filter((_, i) => i % step === 0).map((p) => ({ ...p, x: x(Date.parse(p.time)) }));
    const size = Math.min(52, Math.round((top - 14) * 0.9));
    const around = (x: number) => ({
      position: "absolute" as const,
      left: x - WIDE / 2,
      width: WIDE,
      display: "flex",
      justifyContent: "center",
      lineHeight: 1,
    });
    const label = { top: h - T.small, fontSize: T.small };
    return (
      <div style={{ display: "flex", position: "relative", width: w, height: h }}>
        {marks.map((p) => (
          <div style={{ ...around(p.x), top: top - 14 - size, fontSize: size, fontWeight: 500 }}>{temp(p.temp)}</div>
        ))}
        <img alt="" src={svgUri(svg)} width={w} height={LINE} style={{ position: "absolute", left: 0, top }} />
        {marks.map((p) =>
          // An hour gives way to the time of the change when they would touch.
          turns.some((s) => Math.abs(p.x - s.x) < 64) ? null : (
            <div style={{ ...around(p.x), ...label, fontWeight: 400 }}>
              {String(localParts(new Date(p.time), timezone).hour).padStart(2, "0")}
            </div>
          ),
        )}
        {turns.map((s) => (
          <div style={{ ...around(s.x), ...label, fontWeight: 600 }}>{clock(s.at, ctx)}</div>
        ))}
      </div>
    );
  },
});
