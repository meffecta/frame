import type { Config } from "../config";
import { Color, type ColorName, HEIGHT, WIDTH } from "../device/spec";
import type { Telemetry } from "../device/telemetry";
import type { DashboardData } from "../sources/index";
import type { WeatherData, WeatherDay } from "../sources/yr";
import { isoWeek, localDateKey, startOfLocalDay } from "../time";
import { allocateRows, type Board, type BoardItem, type BoardLane, buildBoard, type UpcomingDay } from "./board";
import { type Strings, strings } from "./i18n";
import { weatherIconUri } from "./icons";
import { precipSummary, WET_MM } from "./precip";

/**
 * The 1200x1600 portrait family board.
 *
 *   header      weekday, date, week · weather now
 *   hours       next hours of weather
 *   board       one row per person: today | tomorrow (reminders stand out)
 *   upcoming    the following days, one line each, with that day's weather
 *   footer      problems, low battery, location
 *
 * Satori supports a flexbox subset of CSS: any element with more than one
 * child needs display:flex. Use only the colours in `Color`; anything else is
 * snapped to the nearest panel colour. Sections have fixed heights so the
 * board can be fitted without measuring text.
 */

export interface DashboardProps {
  now: Date;
  config: Config;
  data: DashboardData;
  telemetry?: Telemetry;
  /** Short problems to show in the footer (failed sources, config). */
  notices: string[];
}

const FONT = "Inter";
const PAD = 48;
const PAD_BOTTOM = 18;
const H = {
  header: 196,
  hours: 196,
  colHead: 66,
  row: 52,
  lanePad: 10,
  laneRule: 2,
  upHead: 58,
  upLine: 54,
  footer: 34,
};
const NAME_COL = 176;
const GAP = 24;
const DAY_COL = (WIDTH - 2 * PAD - NAME_COL - 2 * GAP) / 2;

export function Dashboard({ now, config, data, telemetry, notices }: DashboardProps) {
  const tz = config.timezone;
  const t = strings(config.locale);
  const today = localDateKey(now, tz);
  const weather = data.weather?.data;
  const showBoard = data.calendar || config.people.length > 0 || config.calendars.length > 0;
  const board = showBoard ? buildBoard(data.calendar?.data.events ?? [], config, now, t.everyone) : undefined;
  const lowBattery =
    telemetry?.batteryMv !== undefined && !telemetry.usb && telemetry.batteryMv > 0 && telemetry.batteryMv < config.lowBatteryMv;
  const nf2 = new Intl.NumberFormat(config.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const available = HEIGHT - PAD - PAD_BOTTOM - H.header - (weather ? H.hours + 3 : 0) - 6 - H.footer;

  return (
    <div
      style={{
        width: WIDTH,
        height: HEIGHT,
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        padding: PAD,
        paddingBottom: PAD_BOTTOM,
        backgroundColor: Color.white,
        color: Color.black,
        fontFamily: FONT,
      }}
    >
      <Header now={now} today={today} config={config} weather={weather} t={t} />
      {weather ? <Hours weather={weather} config={config} /> : null}
      <Rule height={6} />
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, overflow: "hidden" }}>
        {board ? <BoardView board={board} config={config} weather={weather} height={available} t={t} /> : null}
      </div>
      <Footer
        items={[
          ...(lowBattery ? [{ text: `${t.lowBattery} (${nf2.format(telemetry!.batteryMv! / 1000)} V)`, color: Color.red }] : []),
          ...notices.map((text) => ({ text, color: Color.black })),
        ]}
        right={config.location?.name}
      />
    </div>
  );
}

// --- header & weather --------------------------------------------------------

function Header({ now, today, config, weather, t }: { now: Date; today: string; config: Config; weather?: WeatherData; t: Strings }) {
  const weekday = capitalize(new Intl.DateTimeFormat(config.locale, { weekday: "long", timeZone: config.timezone }).format(now));
  const date = new Intl.DateTimeFormat(config.locale, { day: "numeric", month: "long", timeZone: config.timezone }).format(now);
  const todayW = weather?.days.find((d) => d.date === today);
  const rain = weather ? precipSummary(weather.hours, config.timezone, config.locale, t) : { wet: false, text: "" };
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", height: H.header, flexShrink: 0 }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 100, fontWeight: 800, lineHeight: 1, letterSpacing: -3 }}>{weekday}</div>
        <div style={{ display: "flex", alignItems: "center", marginTop: 18 }}>
          <div style={{ fontSize: 50, fontWeight: 600 }}>{date}</div>
          <div
            style={{
              marginLeft: 24,
              fontSize: 32,
              fontWeight: 700,
              color: Color.white,
              backgroundColor: Color.red,
              padding: "4px 16px",
              borderRadius: 10,
            }}
          >
            {`${t.week} ${isoWeek(today)}`}
          </div>
        </div>
      </div>
      {weather ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
          <div style={{ display: "flex", alignItems: "center", height: 110 }}>
            <img alt="" src={weatherIconUri(weather.now.symbol)} width={110} height={110} />
            <div style={{ fontSize: 104, fontWeight: 800, letterSpacing: -4, marginLeft: 12 }}>{temp(weather.now.temp)}</div>
          </div>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 600, marginTop: 2 }}>
            {todayW ? <span>{`${temp(todayW.max)} / ${temp(todayW.min)}`}</span> : null}
            <span style={{ marginLeft: 24 }}>{`${Math.round(weather.now.windSpeed)} m/s`}</span>
          </div>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 800, marginTop: 4, color: rain.wet ? Color.blue : Color.black }}>
            {rain.text}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The next 12 hours: an icon and temperature every 2 hours, and below it one
 * blue bar per hour for precipitation (square-root scale so drizzle shows),
 * with the 2-hour total under the baseline.
 */
function Hours({ weather, config }: { weather: WeatherData; config: Config }) {
  const fmt = new Intl.DateTimeFormat(config.locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: config.timezone });
  const inner = WIDTH - 2 * PAD;
  const hourW = inner / 12;
  const pairs = Array.from({ length: Math.ceil(weather.hours.length / 2) }, (_, i) => weather.hours.slice(2 * i, 2 * i + 2));
  const barMax = 54;
  const barH = (mm: number) => (mm < WET_MM ? 0 : Math.max(8, Math.round(barMax * Math.min(1, Math.sqrt(mm / 4)))));
  return (
    <div style={{ display: "flex", flexDirection: "column", flexShrink: 0, height: H.hours + 3 }}>
      <Rule height={3} />
      <div style={{ display: "flex", marginTop: 10 }}>
        {pairs.map((p) => (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 2 * hourW }}>
            <div style={{ fontSize: 26, fontWeight: 700 }}>{fmt.format(new Date(p[0].time))}</div>
            <div style={{ display: "flex", alignItems: "center", height: 62 }}>
              <img alt="" src={weatherIconUri(p[0].symbol)} width={60} height={60} />
              <div style={{ fontSize: 36, fontWeight: 800, marginLeft: 6 }}>{temp(p[0].temp)}</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", height: barMax, marginTop: 4 }}>
        {weather.hours.map((h) => (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-end", width: hourW, height: barMax }}>
            <div style={{ width: hourW - 22, height: barH(h.precip ?? 0), backgroundColor: Color.blue, borderRadius: 3 }} />
          </div>
        ))}
      </div>
      <Rule height={2} />
      <div style={{ display: "flex", height: 8 }}>
        {weather.hours.map((_, i) => (
          <div style={{ display: "flex", width: hourW, height: i % 2 === 0 ? 8 : 4, borderLeft: `2px solid ${Color.black}` }} />
        ))}
      </div>
      <div style={{ display: "flex", height: 26 }}>
        {pairs.map((p) => {
          const mm = p.reduce((sum, h) => sum + (h.precip ?? 0), 0);
          return (
            <div style={{ display: "flex", justifyContent: "center", width: 2 * hourW, fontSize: 22, fontWeight: 700, color: Color.blue }}>
              {mm >= WET_MM ? `${num(mm, config.locale)} mm` : ""}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// --- board -------------------------------------------------------------------

function BoardView({
  board,
  config,
  weather,
  height,
  t,
}: {
  board: Board;
  config: Config;
  weather?: WeatherData;
  height: number;
  t: Strings;
}) {
  const tz = config.timezone;
  const rel = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
  const short = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", month: "short", timeZone: tz });

  const laneOverhead = 2 * H.lanePad + H.laneRule;
  const boardSpace = height - H.colHead;
  const upcomingMin = board.upcoming.length > 0 ? H.upHead + Math.min(2, board.upcoming.length) * H.upLine : 0;
  const needs = board.lanes.map((l) => Math.max(1, l.today.length, l.tomorrow.length));
  const rows = allocateRows(needs, boardSpace, H.row, laneOverhead, upcomingMin);
  const lanesHeight = rows.reduce((sum, r) => sum + laneOverhead + r * H.row, 0);
  const upcomingLines = Math.max(0, Math.min(board.upcoming.length, Math.floor((boardSpace - lanesHeight - H.upHead) / H.upLine)));

  const dayHead = (date: string, offset: number) => {
    const w = weather?.days.find((d) => d.date === date);
    return (
      <div style={{ display: "flex", alignItems: "center", width: DAY_COL, marginRight: offset === 0 ? GAP : 0 }}>
        <div style={{ fontSize: 38, fontWeight: 800, whiteSpace: "nowrap", flexShrink: 0, color: offset === 0 ? Color.red : Color.black }}>
          {capitalize(rel.format(offset, "day"))}
        </div>
        <div style={{ fontSize: 26, fontWeight: 600, marginLeft: 12, whiteSpace: "nowrap", flexShrink: 0 }}>
          {short.format(startOfLocalDay(date, tz)).replace(/\.$/, "")}
        </div>
        {w && offset > 0 ? <MiniWeather day={w} locale={config.locale} compact pushRight /> : null}
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", height: H.colHead }}>
        <div style={{ width: NAME_COL + GAP }} />
        {dayHead(board.today, 0)}
        {dayHead(board.tomorrow, 1)}
      </div>
      {board.lanes.map((lane, i) => (
        <LaneRow lane={lane} rows={rows[i]} t={t} />
      ))}
      {upcomingLines > 0 ? <Upcoming days={board.upcoming.slice(0, upcomingLines)} config={config} weather={weather} t={t} /> : null}
    </div>
  );
}

function LaneRow({ lane, rows, t }: { lane: BoardLane; rows: number; t: Strings }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
      <Rule height={H.laneRule} />
      <div style={{ display: "flex", paddingTop: H.lanePad, paddingBottom: H.lanePad, height: 2 * H.lanePad + rows * H.row }}>
        <div style={{ display: "flex", width: NAME_COL, marginRight: GAP }}>
          <NamePill name={lane.lane.name} color={lane.lane.color} />
        </div>
        <Cell items={lane.today} rows={rows} t={t} gap />
        <Cell items={lane.tomorrow} rows={rows} t={t} />
      </div>
    </div>
  );
}

function NamePill({ name, color }: { name: string; color: ColorName }) {
  const dark = color !== "yellow";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: NAME_COL,
        height: H.row,
        borderRadius: 12,
        backgroundColor: Color[color],
        color: dark ? Color.white : Color.black,
        fontSize: name.length > 7 ? 26 : 32,
        fontWeight: 800,
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      {name}
    </div>
  );
}

function Cell({ items, rows, t, gap }: { items: BoardItem[]; rows: number; t: Strings; gap?: boolean }) {
  const overflow = items.length > rows;
  const shown = overflow ? items.slice(0, rows - 1) : items;
  return (
    <div style={{ display: "flex", flexDirection: "column", width: DAY_COL, marginRight: gap ? GAP : 0 }}>
      {shown.map((item) => (
        <ItemRow item={item} />
      ))}
      {overflow ? (
        <div style={{ display: "flex", alignItems: "center", height: H.row, fontSize: 26, fontWeight: 700 }}>
          {t.more(items.length - shown.length)}
        </div>
      ) : null}
    </div>
  );
}

function ItemRow({ item }: { item: BoardItem }) {
  return (
    <div style={{ display: "flex", alignItems: "center", height: H.row }}>
      {item.reminder ? <Bang /> : null}
      {item.time ? <div style={{ width: 98, flexShrink: 0, fontSize: 30, fontWeight: 700 }}>{item.time}</div> : null}
      <div
        style={{
          flexGrow: 1,
          width: 0,
          fontSize: 32,
          fontWeight: item.reminder ? 800 : 400,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {item.title}
      </div>
    </div>
  );
}

/** Reminder marker: a yellow disc with a black "!". */
function Bang() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 32,
        height: 32,
        flexShrink: 0,
        marginRight: 10,
        borderRadius: 16,
        backgroundColor: Color.yellow,
        border: `3px solid ${Color.black}`,
        fontSize: 22,
        fontWeight: 800,
      }}
    >
      !
    </div>
  );
}

function Upcoming({ days, config, weather, t }: { days: UpcomingDay[]; config: Config; weather?: WeatherData; t: Strings }) {
  const tz = config.timezone;
  const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", day: "numeric", timeZone: tz });
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <Rule height={6} />
      <div style={{ display: "flex", alignItems: "flex-end", height: H.upHead, paddingBottom: 6, fontSize: 34, fontWeight: 800 }}>
        {t.upcoming}
      </div>
      {days.map((d) => {
        const w = weather?.days.find((x) => x.date === d.date);
        return (
          <div style={{ display: "flex", alignItems: "center", height: H.upLine }}>
            <div style={{ width: NAME_COL - 36, flexShrink: 0, fontSize: 30, fontWeight: 800 }}>
              {capitalize(fmt.format(startOfLocalDay(d.date, tz)).replace(/\.$/, ""))}
            </div>
            <div style={{ display: "flex", width: 36 + GAP + 120, flexShrink: 0 }}>
              {w ? <MiniWeather day={w} locale={config.locale} compact /> : null}
            </div>
            <div style={{ display: "flex", flexGrow: 1, width: 0, overflow: "hidden", whiteSpace: "nowrap" }}>
              {d.items.map((item) => (
                <div style={{ display: "flex", alignItems: "center", marginRight: 26, flexShrink: 0 }}>
                  <div style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: Color[item.lane.color], marginRight: 8 }} />
                  {item.time ? <span style={{ fontSize: 26, fontWeight: 700, marginRight: 8 }}>{item.time}</span> : null}
                  <span style={{ fontSize: 28, fontWeight: item.reminder ? 800 : 400 }}>{item.title}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MiniWeather({ day, locale, compact, pushRight }: { day: WeatherDay; locale: string; compact?: boolean; pushRight?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", flexShrink: 0, marginLeft: pushRight ? "auto" : 0 }}>
      <img alt="" src={weatherIconUri(day.symbol)} width={44} height={44} />
      <span style={{ fontSize: 26, fontWeight: 700, marginLeft: 4 }}>{`${temp(day.max)}/${temp(day.min)}`}</span>
      {!compact && day.precip > 0 ? (
        <span style={{ fontSize: 22, fontWeight: 600, marginLeft: 8, color: Color.blue }}>{`${num(day.precip, locale)} mm`}</span>
      ) : null}
    </div>
  );
}

// --- chrome ------------------------------------------------------------------

function Footer({ items, right }: { items: { text: string; color: string }[]; right?: string }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-end",
        height: H.footer,
        flexShrink: 0,
        fontSize: 22,
        fontWeight: 600,
      }}
    >
      <div style={{ display: "flex", flexGrow: 1, width: 0, overflow: "hidden", whiteSpace: "nowrap" }}>
        {items.map((it) => (
          <span style={{ color: it.color, marginRight: 24 }}>{it.text}</span>
        ))}
      </div>
      {right ? <div style={{ marginLeft: 24 }}>{right}</div> : null}
    </div>
  );
}

function Rule({ height }: { height: number }) {
  return <div style={{ height, backgroundColor: Color.black, width: "100%", flexShrink: 0 }} />;
}

// --- formatting --------------------------------------------------------------

function temp(c: number): string {
  const r = Math.round(c);
  return `${r === 0 ? 0 : r}°`; // avoid "-0°"
}

function num(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
}

function capitalize(s: string): string {
  return s.charAt(0).toLocaleUpperCase() + s.slice(1);
}
