import { z } from "zod";
import { defineSource } from "../kit/source";
import { localParts } from "../time";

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

export const electricity = defineSource({
  id: "electricity",
  name: { en: "Electricity", sv: "Elpris", nb: "Strømpris", de: "Strompreis" },
  settings: {
    ELECTRICITY_AREA: z
      .string()
      .toUpperCase()
      .pipe(z.enum(["SE1", "SE2", "SE3", "SE4"]))
      .describe("Swedish bidding zone: `SE1`, `SE2`, `SE3` or `SE4`."),
  },
  quiet: true,
  load: ({ config, today, settings, fetch, remember }): Promise<ElectricityData> => {
    const area = settings.ELECTRICITY_AREA;
    return remember(`${area}:${today}`, 3 * 86_400, async () => {
      const [y, m, d] = today.split("-");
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
      return { area, date: today, hours: known.map((p, i) => p ?? known[i - 1] ?? known[i + 1] ?? 0) };
    });
  },
  stillGood: (data, { today }) => data.date === today,
});
