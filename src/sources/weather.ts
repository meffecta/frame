import { z } from "zod";
import { defineSource, type SourceContext } from "../kit/source";
import { getJson, putJson } from "../store";
import { localDateKey, localParts } from "../time";

/**
 * Weather from MET Norway (the API behind yr.no), locationforecast 2.0 "compact".
 * Terms: https://api.met.no/doc/TermsOfService — requires an identifying
 * User-Agent with contact info, honouring Expires, and If-Modified-Since.
 * Coordinates are rounded to 4 decimals in src/content.ts (their caching requirement).
 */

export interface WeatherPoint {
  time: string; // ISO UTC
  temp: number;
  symbol?: string; // met.no symbol code, e.g. "partlycloudy_day"
  precip?: number; // mm over the following period
}

export interface WeatherDay {
  date: string; // local YYYY-MM-DD
  min: number;
  max: number;
  symbol?: string;
  precip: number; // mm
}

export interface WeatherData {
  updatedAt: string;
  now: WeatherPoint & { windSpeed: number; windFrom: number };
  /** The next 12 hours, hourly, starting with the current hour. `precip` is mm in that hour. */
  hours: WeatherPoint[];
  days: WeatherDay[];
}

interface CachedResponse {
  body: string;
  lastModified?: string;
  expires?: number; // epoch ms
}

const BASE = "https://api.met.no/weatherapi/locationforecast/2.0/compact";

const settings = {
  contact: z
    .string()
    .regex(/^[\x20-\x7e]+$/)
    .max(200)
    .describe("Your email address or website. MET Norway, where the forecast comes from, requires a way to reach whoever asks.")
    .meta({ title: "Contact for the weather service" }),
};

export const weather = defineSource({
  id: "weather",
  name: { en: "Weather", sv: "Väder", nb: "Vær", de: "Wetter" },
  settings,
  requires: (config) => (config.location ? undefined : "set the place"),
  async load(ctx): Promise<WeatherData> {
    const body = await fetchForecast(ctx);
    return summarize(JSON.parse(body) as MetResponse, ctx.now, ctx.config.timezone);
  },
});

/** An unused forecast is forgotten after this long. */
const KEEP_S = 7 * 86_400;

async function fetchForecast({ config, now, store, fetch, settings }: SourceContext<{ contact: string }>): Promise<string> {
  const { lat, lon } = config.location!;
  const cacheKey = `${lat},${lon}`;
  const cached = await getJson<CachedResponse>(store, cacheKey);
  if (cached?.expires && cached.expires > now.getTime()) return cached.body;

  const headers: Record<string, string> = { "User-Agent": `frame (${settings.contact})` };
  if (cached?.lastModified) headers["If-Modified-Since"] = cached.lastModified;
  const res = await fetch(`${BASE}?lat=${lat}&lon=${lon}`, { headers });

  const expires = Date.parse(res.headers.get("Expires") ?? "") || now.getTime() + 30 * 60_000;
  if (res.status === 304 && cached) {
    await putJson(store, cacheKey, { ...cached, expires } satisfies CachedResponse, KEEP_S);
    return cached.body;
  }
  if (!res.ok) throw new Error(`met.no HTTP ${res.status}`);
  const body = await res.text();
  const fresh: CachedResponse = { body, lastModified: res.headers.get("Last-Modified") ?? undefined, expires };
  await putJson(store, cacheKey, fresh, KEEP_S);
  return body;
}

// --- parsing -----------------------------------------------------------------

interface MetPeriod {
  summary?: { symbol_code?: string };
  details?: { precipitation_amount?: number };
}
interface MetEntry {
  time: string;
  data: {
    instant: { details: { air_temperature: number; wind_speed?: number; wind_from_direction?: number } };
    next_1_hours?: MetPeriod;
    next_6_hours?: MetPeriod;
    next_12_hours?: MetPeriod;
  };
}
export interface MetResponse {
  properties: { meta: { updated_at: string }; timeseries: MetEntry[] };
}

const HOUR = 3_600_000;

export function summarize(res: MetResponse, now: Date, tz: string, opts = { hours: 12, days: 9 }): WeatherData {
  const series = res.properties.timeseries.map((e) => ({ ...e, t: Date.parse(e.time) })).sort((a, b) => a.t - b.t);
  if (series.length === 0) throw new Error("met.no returned no timeseries");

  // Current conditions: the hour containing `now`, else the first future entry.
  const nowIdx = Math.max(
    0,
    series.findLastIndex((e) => e.t <= now.getTime()),
  );
  const cur = series[nowIdx];
  const nowPoint = {
    time: cur.time,
    temp: cur.data.instant.details.air_temperature,
    symbol: symbolOf(cur),
    precip: cur.data.next_1_hours?.details?.precipitation_amount,
    windSpeed: cur.data.instant.details.wind_speed ?? 0,
    windFrom: cur.data.instant.details.wind_from_direction ?? 0,
  };

  // Hourly from the current hour. met.no has hourly steps for the first ~2.5 days.
  const hours: WeatherPoint[] = [];
  for (let k = 0; k < opts.hours; k++) {
    const e = series.find((s) => s.t === cur.t + k * HOUR);
    if (!e?.data.next_1_hours) break;
    hours.push({
      time: e.time,
      temp: e.data.instant.details.air_temperature,
      symbol: e.data.next_1_hours.summary?.symbol_code,
      precip: e.data.next_1_hours.details?.precipitation_amount ?? 0,
    });
  }

  // Daily summaries in local days, from today.
  const byDay = new Map<string, { temps: number[]; precip: number; noonSymbol?: { dist: number; code: string } }>();
  for (let i = nowIdx; i < series.length; i++) {
    const e = series[i];
    const key = localDateKey(new Date(e.t), tz);
    let d = byDay.get(key);
    if (!d) {
      d = { temps: [], precip: 0 };
      byDay.set(key, d);
    }
    d.temps.push(e.data.instant.details.air_temperature);

    const step = i + 1 < series.length ? series[i + 1].t - e.t : 6 * HOUR;
    const amount = step <= HOUR ? e.data.next_1_hours?.details?.precipitation_amount : e.data.next_6_hours?.details?.precipitation_amount;
    d.precip += amount ?? 0;

    // Day symbol: the 6-hour forecast starting closest to local 12:00 (or later on today).
    const six = e.data.next_6_hours?.summary?.symbol_code;
    if (six) {
      const hour = localParts(new Date(e.t), tz).hour;
      const dist = Math.abs(hour - 12);
      if (!d.noonSymbol || dist < d.noonSymbol.dist) d.noonSymbol = { dist, code: six };
    }
  }
  const days: WeatherDay[] = [...byDay.entries()].slice(0, opts.days).map(([date, d]) => ({
    date,
    min: Math.min(...d.temps),
    max: Math.max(...d.temps),
    symbol: d.noonSymbol?.code,
    precip: Math.round(d.precip * 10) / 10,
  }));

  return { updatedAt: res.properties.meta.updated_at, now: nowPoint, hours, days };
}

function symbolOf(e: MetEntry): string | undefined {
  return (
    e.data.next_1_hours?.summary?.symbol_code ?? e.data.next_6_hours?.summary?.symbol_code ?? e.data.next_12_hours?.summary?.symbol_code
  );
}
