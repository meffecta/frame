import { Color } from "../../device/spec";
import { localParts } from "../../time";
import { condition } from "../i18n";
import { weatherIconUri } from "../icons";
import { precipSummary, WET_MM } from "../precip";
import { SCENE_TEXT_WIDTH, sceneUri } from "../scene";
import { capitalize, clock, Empty, Label, svgUri, T, temp, type WidgetProps } from "./ui";

/** The landscape, with the temperature and the rain outlook set on the sky. */
export function Scene({ opts, rect, ctx }: WidgetProps<"scene">) {
  const { weather, config, t } = ctx;
  const rain = weather ? precipSummary(weather.hours, config.timezone, config.locale, t) : undefined;
  const said = condition(weather?.now.symbol, t);
  // "Snöfall / Snö nu–12" says it twice; keep only the hours and the amount then.
  const outlook =
    rain?.kind && rain.detail && said.toLocaleLowerCase().includes(rain.kind.toLocaleLowerCase()) ? capitalize(rain.detail) : rain?.text;
  const left = Math.max(40, ctx.layout.margin);
  // Below the cloud ceiling and clear of the field, which is white under snow.
  const top = Math.max(60, Math.round(rect.h * 0.16));
  const big = Math.max(60, Math.min(176, rect.h - 196 - top));
  return (
    <div style={{ display: "flex", position: "relative", width: rect.w, height: rect.h }}>
      <img
        alt=""
        src={sceneUri(ctx.scene, rect.w, rect.h)}
        width={rect.w}
        height={rect.h}
        style={{ position: "absolute", left: 0, top: 0 }}
      />
      {opts.temperature && weather ? (
        <div
          style={{
            position: "absolute",
            left,
            top,
            width: SCENE_TEXT_WIDTH - left,
            display: "flex",
            flexDirection: "column",
            color: Color.white,
          }}
        >
          <div style={{ fontSize: big, fontWeight: 400, lineHeight: 1, letterSpacing: -big * 0.03, marginLeft: -big * 0.04 }}>
            {temp(weather.now.temp)}
          </div>
          <div style={{ fontSize: 38, fontWeight: 600, marginTop: 2, whiteSpace: "nowrap" }}>{said}</div>
          <div style={{ fontSize: 28, fontWeight: 500, marginTop: 2, whiteSpace: "nowrap" }}>{outlook ?? ""}</div>
        </div>
      ) : null}
    </div>
  );
}

/** Current weather in type only. */
export function Weather({ opts, ctx }: WidgetProps<"weather">) {
  const { weather, config, t } = ctx;
  const align = opts.align === "center" ? "center" : "flex-start";
  if (!weather) {
    return (
      <div style={{ display: "flex", flexGrow: 1, alignItems: "center", justifyContent: align }}>
        <Empty text={t.noWeather} />
      </div>
    );
  }
  const today = weather.days.find((d) => d.date === ctx.today);
  const rain = precipSummary(weather.hours, config.timezone, config.locale, t);
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align, justifyContent: "center" }}>
      {config.location?.name ? <Label text={config.location.name} ctx={ctx} color={ctx.accent} height={40} /> : null}
      <div style={{ display: "flex", alignItems: "center", height: 190 }}>
        <img alt="" src={weatherIconUri(weather.now.symbol)} width={150} height={150} />
        <div style={{ fontSize: 190, fontWeight: 300, lineHeight: 1, letterSpacing: -6, marginLeft: 20 }}>{temp(weather.now.temp)}</div>
      </div>
      <div style={{ fontSize: 44, fontWeight: 500, marginTop: 8 }}>{condition(weather.now.symbol, t)}</div>
      <div style={{ display: "flex", fontSize: T.body, fontWeight: 400, marginTop: 6 }}>
        {today ? <div style={{ marginRight: 28 }}>{`${temp(today.max)} / ${temp(today.min)}`}</div> : null}
        <div>{`${Math.round(weather.now.windSpeed)} m/s`}</div>
      </div>
      <div style={{ fontSize: T.body, fontWeight: 500, marginTop: 4, color: rain.wet ? Color.blue : Color.black }}>{rain.text}</div>
    </div>
  );
}

/**
 * The next 12 hours as a temperature curve over one precipitation bar per
 * hour (square-root scale, so drizzle is visible next to a downpour).
 */
export function Hours({ opts, rect, ctx }: WidgetProps<"hours">) {
  const { weather, config, t } = ctx;
  if (!weather || weather.hours.length < 2) return <Empty text={t.noWeather} />;
  const hours = weather.hours;
  const n = hours.length;
  const { w, h } = rect;
  const slot = w / n;
  const cx = (i: number) => Math.round(slot * (i + 0.5));
  const axisH = 34;
  const base = h - axisH; // the baseline the bars stand on
  const iconH = opts.icons ? 46 : 0;
  const top = 38 + iconH; // room for the temperature labels (and icons)
  const curveBottom = Math.max(top + 20, base - 44);
  const temps = hours.map((p) => p.temp);
  const lo = Math.min(...temps);
  const hi = Math.max(...temps);
  const span = Math.max(2, hi - lo);
  const y = (c: number) => Math.round(curveBottom - ((c - lo) / span) * (curveBottom - top));
  const barMax = Math.min(56, base - top);
  const barH = (mm: number) => (mm < WET_MM ? 0 : Math.max(8, Math.round(barMax * Math.min(1, Math.sqrt(mm / 4)))));
  const barW = Math.round(slot * 0.56);

  const bars = hours
    .map((p, i) => {
      const bh = barH(p.precip ?? 0);
      return bh > 0
        ? `<rect x="${cx(i) - Math.round(barW / 2)}" y="${base - bh}" width="${barW}" height="${bh}" fill="${Color.blue}"/>`
        : "";
    })
    .join("");
  const line = hours.map((p, i) => `${cx(i)},${y(p.temp)}`).join(" ");
  const marks = hours.map((p, i) => (i % 2 === 0 ? `<circle cx="${cx(i)}" cy="${y(p.temp)}" r="7" fill="${Color.black}"/>` : "")).join("");
  const ticks = hours
    .map((_, i) => `<rect x="${cx(i) - 1}" y="${base}" width="2" height="${i % 2 === 0 ? 8 : 4}" fill="${Color.black}"/>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g shape-rendering="crispEdges">${bars}<rect x="0" y="${base - 1}" width="${w}" height="2" fill="${Color.black}"/>${ticks}</g><polyline points="${line}" fill="none" stroke="${Color.black}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>${marks}</svg>`;

  const box = 96;
  return (
    <div style={{ display: "flex", position: "relative", width: w, height: h }}>
      <img alt="" src={svgUri(svg)} width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }} />
      {hours.map((p, i) =>
        i % 2 === 0 ? (
          <div
            style={{
              position: "absolute",
              left: cx(i) - box / 2,
              top: y(p.temp) - 42 - iconH,
              width: box,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            {opts.icons ? <img alt="" src={weatherIconUri(p.symbol)} width={44} height={44} /> : null}
            <div style={{ fontSize: 26, fontWeight: 500, lineHeight: 1.1 }}>{temp(p.temp)}</div>
          </div>
        ) : null,
      )}
      {hours.map((p, i) =>
        i % 2 === 0 ? (
          <div
            style={{ position: "absolute", left: cx(i) - box / 2, top: base + 9, width: box, display: "flex", justifyContent: "center" }}
          >
            <div style={{ fontSize: 22, fontWeight: 400, lineHeight: 1.1 }}>
              {String(localParts(new Date(p.time), config.timezone).hour).padStart(2, "0")}
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
}

/** The coming days, one column each. */
export function Forecast({ opts, ctx }: WidgetProps<"forecast">) {
  const { weather, config, t } = ctx;
  const days = (weather?.days ?? []).filter((d) => d.date > ctx.today).slice(0, opts.days);
  if (days.length === 0) return <Empty text={t.noWeather} />;
  const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", timeZone: "UTC" });
  return (
    <div style={{ display: "flex", flexGrow: 1, alignItems: "center" }}>
      {days.map((d) => (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexGrow: 1, flexBasis: 0 }}>
          <Label
            text={fmt.format(new Date(`${d.date}T12:00:00Z`)).replace(/\.$/, "")}
            ctx={ctx}
            color={ctx.almanac[d.date]?.red ? Color.red : undefined}
            height={34}
          />
          <img alt="" src={weatherIconUri(d.symbol)} width={84} height={84} />
          <div style={{ display: "flex", alignItems: "baseline", marginTop: 4 }}>
            <div style={{ fontSize: 36, fontWeight: 500 }}>{temp(d.max)}</div>
            <div style={{ fontSize: 26, fontWeight: 400, marginLeft: 10 }}>{temp(d.min)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function sunIcon(rising: boolean): string {
  const arrow = rising ? "M22,3 L31,14 H25 V20 H19 V14 H13 Z" : "M22,20 L31,9 H25 V3 H19 V9 H13 Z";
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44" shape-rendering="crispEdges"><path d="${arrow}" fill="${Color.black}"/><path d="M6,38 A16,16 0 0 1 38,38 Z" fill="${Color.black}"/><path d="M10,38 A12,12 0 0 1 34,38 Z" fill="${Color.yellow}"/><rect x="0" y="38" width="44" height="4" fill="${Color.black}"/></svg>`,
  );
}

/** Sunrise, sunset and how much daylight there is. */
export function Sun({ opts, ctx }: WidgetProps<"sun">) {
  const { sun, t } = ctx;
  const align = opts.align === "right" ? "flex-end" : opts.align === "center" ? "center" : "flex-start";
  if (!sun) {
    return (
      <div style={{ display: "flex", flexGrow: 1, justifyContent: align }}>
        <Empty text={t.noSun} />
      </div>
    );
  }
  const { day, changeMinutes } = sun;
  const length = t.daylight(Math.floor(day.daylightMinutes / 60), day.daylightMinutes % 60);
  const time = (d: Date | undefined, rising: boolean) =>
    d ? (
      <div style={{ display: "flex", alignItems: "center", marginLeft: rising ? 0 : 30 }}>
        <img alt="" src={sunIcon(rising)} width={44} height={44} />
        <div style={{ fontSize: 44, fontWeight: 500, marginLeft: 12, lineHeight: 1 }}>{clock(d, ctx)}</div>
      </div>
    ) : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align }}>
      <div style={{ display: "flex", alignItems: "center", height: 64 }}>
        {time(day.sunrise, true)}
        {time(day.sunset, false)}
      </div>
      <div style={{ fontSize: T.small, fontWeight: 400, marginTop: 6, whiteSpace: "nowrap" }}>
        {changeMinutes !== 0 ? `${capitalize(length)}, ${t.daylightChange(changeMinutes)}` : capitalize(length)}
      </div>
    </div>
  );
}
