import { sunAltitude } from "../astro";
import { Color, clock, defineWidget, Empty, localParts, svgUri, T, temp, z } from "../kit";
import { sunTimes } from "../kit/sun";
import { weatherIconUri } from "../render/icons";
import { WET_MM } from "../render/precip";
import { weather } from "../sources/weather";

/** Between the two bars of rain in a column. */
const GAP = 8;

/**
 * The next 12 hours as one band: blue while the sun is up, black while it is
 * down, with the time of the change in bold. On it, every other hour, the
 * weather and the temperature, each in the middle of its two hours, and a bar of rain for each hour that has any
 * (square-root scale, so drizzle is visible next to a downpour).
 */
export const hours = defineWidget({
  type: "hours",
  name: "Next 12 hours",
  group: "Day and weather",
  description:
    "The next 12 hours as a band, blue while the sun is up and black while it is down: temperature every two hours and a bar for each hour with rain or snow. Best as a full-width row with bleed.",
  options: {
    icons: z.boolean().default(true).describe("Show the weather as an icon above each temperature.").meta({ title: "Weather icons" }),
  },
  needs: () => ({ weather: weather() }),
  surface: "filled",
  row: { height: 264, bleed: true },
  render({ options, data, rect, ctx, t }) {
    const { config } = ctx;
    const { hours } = data.weather;
    if (hours.length < 2) return <Empty text={t.nothing} />;
    const sun = sunTimes(ctx);
    const { w, h } = rect;
    // Two hours to a column, and the columns share the whole width: as far from the left edge as from the right.
    const slot = w / (2 * Math.ceil(hours.length / 2));
    const x = (i: number) => Math.round(i * slot);
    const column = (i: number) => ({
      position: "absolute" as const,
      left: x(i),
      width: x(i + 2) - x(i),
      display: "flex",
      justifyContent: "center",
    });
    const start = Date.parse(hours[0].time);

    // Where the sky changes: at the nearest hour that has a label, so that no
    // figure is cut in two. The exact time is written there instead of the hour.
    const turns = [
      { at: sun?.day.sunrise, up: true },
      { at: sun?.day.sunset, up: false },
      { at: sun?.tomorrow.sunrise, up: true },
      { at: sun?.tomorrow.sunset, up: false },
    ].flatMap(({ at, up }) => {
      const hour = at ? (at.getTime() - start) / 3_600_000 : -1;
      const i = Math.round(hour / 2) * 2;
      return at && hour > 0 && i < hours.length ? [{ at, up, i }] : [];
    });
    const { location } = config;
    const upAtStart = !location || (turns.length > 0 ? !turns[0].up : sunAltitude(new Date(start), location.lat, location.lon) > 0);
    const sky = (i: number) => ((turns.findLast((s) => s.i <= i)?.up ?? upAtStart) ? "blue" : "black");
    const fields = hours.map((_, i) => {
      const to = i === hours.length - 1 ? w : x(i + 1);
      return `<rect x="${x(i)}" y="0" width="${to - x(i)}" height="${h}" fill="${Color[sky(i)]}"/>`;
    });

    const pad = Math.max(16, Math.round(h * 0.11));
    const hourTop = h - pad - 26;
    const base = hourTop - 14; // what the rain bars stand on
    const spare = base - pad - 62; // between the temperatures and the baseline
    const icons = options.icons && spare - 66 >= 20; // a low band goes without
    const barMax = Math.max(8, Math.min(64, icons ? spare - 66 : spare));
    // The two hours of a column stand close together, under its temperature.
    const barW = Math.round(slot * 0.62);
    const bars = hours.map((p, i) => {
      const mm = p.precip ?? 0;
      if (mm < WET_MM) return "";
      const bh = Math.max(8, Math.round(barMax * Math.min(1, Math.sqrt(mm / 4))));
      return `<rect x="${i % 2 === 0 ? x(i + 1) - GAP / 2 - barW : x(i) + GAP / 2}" y="${base - bh}" width="${barW}" height="${bh}" fill="${Color.white}"/>`;
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${fields.join("")}${bars.join("")}</svg>`;

    return (
      <div style={{ display: "flex", position: "relative", width: w, height: h, color: Color.white }}>
        <img alt="" src={svgUri(svg)} width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }} />
        {hours.map((p, i) => {
          if (i % 2 === 1) return null;
          return (
            <div style={{ ...column(i), top: pad, flexDirection: "column", alignItems: "center" }}>
              {icons ? <img alt="" src={weatherIconUri(p.symbol, sky(i))} width={64} height={64} style={{ marginBottom: 2 }} /> : null}
              <div style={{ fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: -1 }}>{temp(p.temp)}</div>
            </div>
          );
        })}
        {hours.map((p, i) => {
          const turn = turns.find((s) => s.i === i);
          if (!turn && i % 2 === 1) return null;
          const text = turn ? clock(turn.at, ctx) : String(localParts(new Date(p.time), config.timezone).hour).padStart(2, "0");
          return (
            <div
              style={{
                ...column(i),
                top: hourTop,
                fontSize: T.small,
                fontWeight: turn ? 600 : 400,
                lineHeight: 1,
              }}
            >
              {text}
            </div>
          );
        })}
      </div>
    );
  },
});
