import { sunAltitude } from "../../astro";
import { Color, WIDTH } from "../../device/spec";
import { localParts } from "../../time";
import { condition } from "../i18n";
import { weatherIconUri } from "../icons";
import { precipSummary, WET_MM } from "../precip";
import { SCENE_TEXT_WIDTH, sceneUri } from "../scene";
import { capitalize, clock, Empty, FACTS_H, Facts, Label, svgUri, T, temp, type WidgetProps } from "./ui";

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

/** Current weather in type only. In a low box: the temperature, and one line under it. */
export function Weather({ opts, rect, ctx }: WidgetProps<"weather">) {
  const { weather, config, t } = ctx;
  const align = opts.align === "center" ? "center" : opts.align === "right" ? "flex-end" : "flex-start";
  if (!weather) {
    return (
      <div style={{ display: "flex", flexGrow: 1, alignItems: "center", justifyContent: align }}>
        <Empty text={t.noWeather} />
      </div>
    );
  }
  const today = weather.days.find((d) => d.date === ctx.today);
  const rain = precipSummary(weather.hours, config.timezone, config.locale, t);
  const said = condition(weather.now.symbol, t);
  const range = today ? [`${temp(today.max)} / ${temp(today.min)}`] : [];
  // The rain is named only when it is something else than what is falling now.
  const named = rain.kind && !said.toLocaleLowerCase().includes(rain.kind.toLocaleLowerCase()) ? `${rain.kind} ` : "";
  const falling = rain.wet ? [`${named}${rain.when}`, `${rain.amount}`] : [];

  if (rect.h < 320) {
    const room = rect.h - FACTS_H;
    const text = temp(weather.now.temp);
    const size = Math.min(room * 1.12, rect.w / (text.length * 0.56));
    return (
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align }}>
        <div style={{ display: "flex", height: room, alignItems: "flex-end" }}>
          <div style={{ fontSize: size, fontWeight: 500, lineHeight: 0.9, letterSpacing: -size * 0.045 }}>{text}</div>
        </div>
        <Facts facts={[said, ...(rain.wet ? falling : range)]} width={rect.w} />
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align, justifyContent: "center" }}>
      {config.location?.name ? <Label text={config.location.name} height={40} /> : null}
      <div style={{ display: "flex", alignItems: "center", height: 200 }}>
        <img alt="" src={weatherIconUri(weather.now.symbol)} width={150} height={150} />
        <div style={{ fontSize: 200, fontWeight: 500, lineHeight: 1, letterSpacing: -9, marginLeft: 24 }}>{temp(weather.now.temp)}</div>
      </div>
      <Facts facts={[said, ...range, `${Math.round(weather.now.windSpeed)} m/s`]} width={rect.w} />
      <Facts facts={rain.wet ? falling.map(capitalize) : [rain.text]} width={rect.w} quiet />
    </div>
  );
}

/** How far left of an hour's text its field begins. */
const EDGE = 12;

/**
 * The next 12 hours as one band: blue while the sun is up, black while it is
 * down, with the time of the change in bold. On it, every other hour, the
 * weather and the temperature, and a bar of rain for each hour that has any
 * (square-root scale, so drizzle is visible next to a downpour).
 */
export function Hours({ opts, rect, ctx }: WidgetProps<"hours">) {
  const { weather, config, t } = ctx;
  if (!weather || weather.hours.length < 2) return <Empty text={t.noWeather} />;
  const hours = weather.hours;
  const { w, h } = rect;
  // Edge to edge, the first hour lines up with the text above and below.
  const inset = w === WIDTH ? ctx.layout.margin : 28;
  const slot = (w - 2 * inset) / hours.length;
  const x = (i: number) => Math.round(inset + i * slot);
  const start = Date.parse(hours[0].time);

  // Where the sky changes: at the nearest hour that has a label, so that no
  // figure is cut in two. The exact time is written there instead of the hour.
  const turns = [
    { at: ctx.sun?.day.sunrise, up: true },
    { at: ctx.sun?.day.sunset, up: false },
    { at: ctx.sun?.tomorrow.sunrise, up: true },
    { at: ctx.sun?.tomorrow.sunset, up: false },
  ].flatMap(({ at, up }) => {
    const hour = at ? (at.getTime() - start) / 3_600_000 : -1;
    const i = Math.round(hour / 2) * 2;
    return at && hour > 0 && i < hours.length ? [{ at, up, i }] : [];
  });
  const { location } = config;
  const upAtStart = !location || (turns.length > 0 ? !turns[0].up : sunAltitude(new Date(start), location.lat, location.lon) > 0);
  const sky = (i: number) => ((turns.findLast((s) => s.i <= i)?.up ?? upAtStart) ? "blue" : "black");
  const fields = hours.map((_, i) => {
    const from = i === 0 ? 0 : x(i) - EDGE;
    const to = i === hours.length - 1 ? w : x(i + 1) - EDGE;
    return `<rect x="${from}" y="0" width="${to - from}" height="${h}" fill="${Color[sky(i)]}"/>`;
  });

  const pad = Math.max(16, Math.round(h * 0.11));
  const hourTop = h - pad - 26;
  const base = hourTop - 14; // what the rain bars stand on
  const spare = base - pad - 62; // between the temperatures and the baseline
  const icons = opts.icons && spare - 66 >= 20; // a low band goes without
  const barMax = Math.max(8, Math.min(64, icons ? spare - 66 : spare));
  const bars = hours.map((p, i) => {
    const mm = p.precip ?? 0;
    if (mm < WET_MM) return "";
    const bh = Math.max(8, Math.round(barMax * Math.min(1, Math.sqrt(mm / 4))));
    return `<rect x="${x(i)}" y="${base - bh}" width="${x(i + 1) - x(i) - EDGE - 2}" height="${bh}" fill="${Color.white}"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${fields.join("")}${bars.join("")}</svg>`;

  return (
    <div style={{ display: "flex", position: "relative", width: w, height: h, color: Color.white }}>
      <img alt="" src={svgUri(svg)} width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }} />
      {hours.map((p, i) => {
        if (i % 2 === 1) return null;
        return (
          <div style={{ position: "absolute", left: x(i), top: pad, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
            {icons ? (
              <img alt="" src={weatherIconUri(p.symbol, sky(i))} width={64} height={64} style={{ marginLeft: -7, marginBottom: 2 }} />
            ) : null}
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
              position: "absolute",
              left: x(i),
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
            text={capitalize(fmt.format(new Date(`${d.date}T12:00:00Z`)).replace(/\.$/, ""))}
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
