import type { WeatherPoint } from "../sources/weather";
import { localParts } from "../time";
import type { Strings } from "./i18n";

/** Below this many mm in an hour we call it dry (met.no reports 0.1 mm steps). */
export const WET_MM = 0.1;

export interface PrecipSummary {
  wet: boolean;
  /** e.g. "Regn 15–18 · 2,3 mm", "Snö nu–11 · 0,6 mm", "Uppehåll närmaste 12 h" */
  text: string;
  /** The kind on its own ("Regn") and the rest ("15–18 · 2,3 mm"), when wet. */
  kind?: string;
  detail?: string;
  /** The two halves of the detail: "15–18" and "2,3 mm". */
  when?: string;
  amount?: string;
}

/** One line answering "will it rain in the coming hours, when, and how much?" */
export function precipSummary(hours: WeatherPoint[], tz: string, locale: string, t: Strings): PrecipSummary {
  if (hours.length === 0) return { wet: false, text: "" }; // no hourly forecast: say nothing
  const wet = hours.filter((h) => (h.precip ?? 0) >= WET_MM);
  if (wet.length === 0) return { wet: false, text: t.dryFor(hours.length) };

  const total = hours.reduce((sum, h) => sum + (h.precip ?? 0), 0);
  const first = wet[0];
  const last = wet[wet.length - 1];
  const hour = (iso: string, plus = 0) => String((localParts(new Date(iso), tz).hour + plus) % 24).padStart(2, "0");
  const from = first === hours[0] ? t.now : hour(first.time);
  const to = hour(last.time, 1);

  const kinds = wet.map((h) => h.symbol ?? "");
  const count = (word: string) => kinds.filter((k) => k.includes(word)).length;
  const kind = count("sleet") > 0 ? t.sleet : count("snow") > count("rain") ? t.snow : t.rain;

  const mm = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.max(WET_MM, Math.round(total * 10) / 10));
  const when = `${from}–${to}`;
  const amount = `${mm} mm`;
  const detail = `${when} · ${amount}`;
  return { wet: true, text: `${kind} ${detail}`, kind, detail, when, amount };
}
