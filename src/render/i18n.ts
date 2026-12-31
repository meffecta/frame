import { shared as de } from "../../languages/de/shared";
import { shared as nb } from "../../languages/nb/shared";
import { shared as sv } from "../../languages/sv/shared";
import { languageOf } from "../kit/words";

/**
 * Words that more than one part of the board uses and Intl cannot produce.
 * Weekday/month names, "today"/"tomorrow" and number formats come from Intl
 * using the locale. A widget's own words are in its own file.
 */
export interface Strings {
  everyone: string;
  rain: string;
  snow: string;
  sleet: string;
  now: string;
  dryFor: (hours: number) => string;
  noEvents: string;
  more: (n: number) => string;
  lowBattery: string;
  stale: string;
  unavailable: string;
  /** In a box whose data could not be had. */
  nothing: string;
  /** In a box whose widget failed. */
  broken: string;
  layoutProblem: string;
  /** What the editor says too. What is not here is said in English. */
  shared: Readonly<Record<string, string>>;
  conditions: Conditions;
}

export interface Conditions {
  clear: string;
  fair: string;
  partly: string;
  cloudy: string;
  fog: string;
  rain: string;
  lightRain: string;
  heavyRain: string;
  showers: string;
  sleet: string;
  snow: string;
  lightSnow: string;
  heavySnow: string;
  snowShowers: string;
  thunder: string;
}

const STRINGS: Record<string, Strings> = {
  en: {
    rain: "Rain",
    snow: "Snow",
    sleet: "Sleet",
    now: "now",
    dryFor: (h: number) => `Dry for the next ${h} h`,
    everyone: "Everyone",
    noEvents: "Nothing planned",
    more: (n: number) => `+${n} more`,
    lowBattery: "Low battery",
    stale: "data from",
    unavailable: "unavailable",
    nothing: "Nothing to show right now",
    broken: "Could not be drawn",
    layoutProblem: "Layout",
    shared: {},
    conditions: {
      clear: "Clear",
      fair: "Mostly clear",
      partly: "Partly cloudy",
      cloudy: "Overcast",
      fog: "Fog",
      rain: "Rain",
      lightRain: "Light rain",
      heavyRain: "Heavy rain",
      showers: "Showers",
      sleet: "Sleet",
      snow: "Snow",
      lightSnow: "Light snow",
      heavySnow: "Heavy snow",
      snowShowers: "Snow showers",
      thunder: "Thunder",
    },
  },
  sv: {
    rain: "Regn",
    snow: "Snö",
    sleet: "Snöblandat regn",
    now: "nu",
    dryFor: (h: number) => `Uppehåll närmaste ${h} h`,
    everyone: sv.Everyone,
    noEvents: "Inget inplanerat",
    more: (n: number) => `+${n} till`,
    lowBattery: "Lågt batteri",
    stale: "data från",
    unavailable: "otillgängligt",
    nothing: "Inget att visa just nu",
    broken: "Kunde inte ritas",
    layoutProblem: "Layout",
    shared: sv,
    conditions: {
      clear: "Klart",
      fair: "Mest klart",
      partly: "Halvklart",
      cloudy: "Mulet",
      fog: "Dimma",
      rain: "Regn",
      lightRain: "Lätt regn",
      heavyRain: "Kraftigt regn",
      showers: "Regnskurar",
      sleet: "Snöblandat regn",
      snow: "Snöfall",
      lightSnow: "Lätt snöfall",
      heavySnow: "Kraftigt snöfall",
      snowShowers: "Snöbyar",
      thunder: "Åska",
    },
  },
  nb: {
    rain: "Regn",
    snow: "Snø",
    sleet: "Sludd",
    now: "nå",
    dryFor: (h: number) => `Opphold neste ${h} t`,
    everyone: nb.Everyone,
    noEvents: "Ingenting planlagt",
    more: (n: number) => `+${n} til`,
    lowBattery: "Lavt batteri",
    stale: "data fra",
    unavailable: "utilgjengelig",
    nothing: "Ingenting å vise akkurat nå",
    broken: "Kunne ikke tegnes",
    layoutProblem: "Layout",
    shared: nb,
    conditions: {
      clear: "Klarvær",
      fair: "Lettskyet",
      partly: "Delvis skyet",
      cloudy: "Skyet",
      fog: "Tåke",
      rain: "Regn",
      lightRain: "Lett regn",
      heavyRain: "Kraftig regn",
      showers: "Regnbyger",
      sleet: "Sludd",
      snow: "Snø",
      lightSnow: "Lett snø",
      heavySnow: "Kraftig snø",
      snowShowers: "Snøbyger",
      thunder: "Torden",
    },
  },
  de: {
    rain: "Regen",
    snow: "Schnee",
    sleet: "Schneeregen",
    now: "jetzt",
    dryFor: (h: number) => `Trocken in den nächsten ${h} Std.`,
    everyone: de.Everyone,
    noEvents: "Nichts geplant",
    more: (n: number) => `+${n} weitere`,
    lowBattery: "Batterie schwach",
    stale: "Daten von",
    unavailable: "nicht verfügbar",
    nothing: "Gerade nichts anzuzeigen",
    broken: "Konnte nicht gezeichnet werden",
    layoutProblem: "Layout",
    shared: de,
    conditions: {
      clear: "Klar",
      fair: "Heiter",
      partly: "Wolkig",
      cloudy: "Bedeckt",
      fog: "Nebel",
      rain: "Regen",
      lightRain: "Leichter Regen",
      heavyRain: "Starker Regen",
      showers: "Regenschauer",
      sleet: "Schneeregen",
      snow: "Schnee",
      lightSnow: "Leichter Schnee",
      heavySnow: "Starker Schnee",
      snowShowers: "Schneeschauer",
      thunder: "Gewitter",
    },
  },
};

export function strings(locale: string): Strings {
  return STRINGS[languageOf(locale)] ?? STRINGS.en;
}

/** What a widget is called, or what has to be set first, in the language of the board. */
export const sharedText = (text: string, t: Strings): string => (Object.hasOwn(t.shared, text) ? t.shared[text] : text);

/** A met.no symbol code in words, e.g. "lightsnowshowers_night" → "Snöbyar". */
export function condition(symbol: string | undefined, t: Strings): string {
  const c = t.conditions;
  const base = (symbol ?? "").replace(/_(day|night|polartwilight)$/, "");
  if (!base) return "";
  if (base.includes("thunder")) return c.thunder;
  if (base.includes("sleet")) return c.sleet;
  const light = base.startsWith("light");
  const heavy = base.startsWith("heavy");
  if (base.includes("snow")) return base.includes("showers") ? c.snowShowers : light ? c.lightSnow : heavy ? c.heavySnow : c.snow;
  if (base.includes("rain")) return base.includes("showers") ? c.showers : light ? c.lightRain : heavy ? c.heavyRain : c.rain;
  if (base === "clearsky") return c.clear;
  if (base === "fair") return c.fair;
  if (base === "partlycloudy") return c.partly;
  if (base === "fog") return c.fog;
  return c.cloudy;
}
