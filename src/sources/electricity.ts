import { getJson, putJson } from "../store";
import { localDateKey, localParts } from "../time";
import type { Source } from "./types";

/**
 * Today's electricity spot price per hour for a Swedish bidding zone, from
 * elprisetjustnu.se (free, no key; they ask for a link back, which the README has).
 * Prices are published the day before and never change, so a day is fetched
 * once. Spot price only: no VAT, grid fees or energy tax.
 */

export interface ElectricityData {
  area: string;
  date: string;
  /** Öre per kWh for each local hour 0-23 (average of the quarter hours). */
  hours: number[];
}

interface ApiSlot {
  SEK_per_kWh: number;
  time_start: string;
}

const BASE = "https://www.elprisetjustnu.se/api/v1/prices";

export const electricitySource: Source<ElectricityData> = {
  id: "electricity",
  optional: true,
  disabledReason: (config) => (config.electricityArea ? undefined : "set ELECTRICITY_AREA (SE1-SE4)"),
  async load({ config, now, store, fetch }) {
    const area = config.electricityArea!;
    const date = localDateKey(now, config.timezone);
    const key = `cache:electricity:${area}:${date}`;
    const cached = await getJson<ElectricityData>(store, key);
    if (cached) return cached;

    const [y, m, d] = date.split("-");
    const res = await fetch(`${BASE}/${y}/${m}-${d}_${area}.json`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`elprisetjustnu HTTP ${res.status}`);
    const slots = (await res.json()) as ApiSlot[];
    const sums = Array.from({ length: 24 }, () => ({ sum: 0, n: 0 }));
    for (const s of slots) {
      const h = sums[localParts(new Date(s.time_start), config.timezone).hour];
      h.sum += s.SEK_per_kWh * 100;
      h.n++;
    }
    // The day summer time starts has no 02:00; that hour borrows its neighbour's price.
    const known = sums.map((h) => (h.n > 0 ? Math.round((h.sum / h.n) * 10) / 10 : undefined));
    if (known.filter((p) => p !== undefined).length < 23) throw new Error("elprisetjustnu returned an incomplete day");
    const data: ElectricityData = { area, date, hours: known.map((p, i) => p ?? known[i - 1] ?? known[i + 1] ?? 0) };
    await putJson(store, key, data, 3 * 86_400);
    return data;
  },
};
