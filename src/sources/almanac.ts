import { getJson, putJson } from "../store";
import { addDays, localDateKey } from "../time";
import type { Source, SourceContext } from "./types";

/**
 * The Swedish almanac: name days, public holidays ("red days") and flag days,
 * from Svenska Dagar (https://sholiday.faboul.se, free, no key). A month never
 * changes, so each month is fetched once and kept.
 */

export interface AlmanacDay {
  date: string; // YYYY-MM-DD
  names: string[];
  /** Sunday or public holiday. */
  red: boolean;
  /** Name of the holiday, e.g. "Juldagen". */
  holiday?: string;
  /** Why the flag is flown, e.g. "Nobeldagen". */
  flagDay?: string;
}

export interface AlmanacData {
  /** Today and the following days, keyed by date. */
  days: Record<string, AlmanacDay>;
}

interface ApiDay {
  datum: string;
  "röd dag"?: string;
  helgdag?: string;
  namnsdag?: string[];
  flaggdag?: string;
}

const BASE = "https://sholiday.faboul.se/dagar/v2.1";
const DAYS_AHEAD = 14;

export const almanacSource: Source<AlmanacData> = {
  id: "almanac",
  optional: true,
  disabledReason: (config) => (config.locale.toLowerCase().startsWith("sv") ? undefined : "the almanac is Swedish (LOCALE=sv-SE)"),
  async load(ctx) {
    const today = localDateKey(ctx.now, ctx.config.timezone);
    const wanted = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i));
    const months = [...new Set(wanted.map((d) => d.slice(0, 7)))];
    const all = (await Promise.all(months.map((m) => month(ctx, m)))).flat();
    const days: Record<string, AlmanacDay> = {};
    for (const d of all) if (wanted.includes(d.date)) days[d.date] = d;
    if (!days[today]) throw new Error("almanac has no entry for today");
    return { days };
  },
};

async function month({ store, fetch }: SourceContext, ym: string): Promise<AlmanacDay[]> {
  const key = `cache:almanac:${ym}`;
  const cached = await getJson<AlmanacDay[]>(store, key);
  if (cached) return cached;
  const res = await fetch(`${BASE}/${ym.replace("-", "/")}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`almanac HTTP ${res.status}`);
  const body = (await res.json()) as { dagar?: ApiDay[] };
  const days = (body.dagar ?? []).map(
    (d): AlmanacDay => ({
      date: d.datum,
      names: d.namnsdag ?? [],
      red: d["röd dag"] === "Ja",
      ...(d.helgdag ? { holiday: d.helgdag } : {}),
      ...(d.flaggdag ? { flagDay: d.flaggdag } : {}),
    }),
  );
  if (days.length === 0) throw new Error("almanac returned no days");
  await putJson(store, key, days, 40 * 86_400);
  return days;
}
