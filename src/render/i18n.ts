/**
 * The few words Intl cannot produce. Weekday/month names, "today"/"tomorrow"
 * and number formats come from Intl using LOCALE; add a language here if the
 * frame shows English labels in an otherwise localised layout.
 */
export interface Strings {
  week: string;
  everyone: string;
  upcoming: string;
  rain: string;
  snow: string;
  sleet: string;
  now: string;
  dryFor: (hours: number) => string;
  noEvents: string;
  more: (n: number) => string;
  allDay: string;
  lowBattery: string;
  stale: string;
  unavailable: string;
  weather: string;
  calendar: string;
  almanac: string;
  electricity: string;
  nameDay: string;
  daylight: (hours: number, minutes: number) => string;
  /** Change in daylight since yesterday; minutes is never 0. */
  daylightChange: (minutes: number) => string;
  notes: string;
  noNotes: string;
  meals: string;
  noMeals: string;
  shopping: string;
  emptyList: string;
  noPrices: string;
  daysUntil: (days: number) => string;
  noCountdown: string;
  noWeather: string;
  noSun: string;
  layoutProblem: string;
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
    week: "Week",
    rain: "Rain",
    snow: "Snow",
    sleet: "Sleet",
    now: "now",
    dryFor: (h: number) => `Dry for the next ${h} h`,
    everyone: "Everyone",
    upcoming: "Coming up",
    noEvents: "Nothing planned",
    more: (n: number) => `+${n} more`,
    allDay: "all day",
    lowBattery: "Low battery",
    stale: "data from",
    unavailable: "unavailable",
    weather: "Weather",
    calendar: "Calendar",
    almanac: "Almanac",
    electricity: "Electricity",
    nameDay: "Name day",
    daylight: (h, m) => `${h} h ${m} min of daylight`,
    daylightChange: (m) => (m > 0 ? `${m} min more than yesterday` : `${-m} min less than yesterday`),
    notes: "Remember",
    noNotes: "Nothing to remember",
    meals: "Dinner",
    noMeals: "No dinners planned",
    shopping: "Shopping",
    emptyList: "The list is empty",
    noPrices: "No prices yet",
    daysUntil: (n) => (n === 1 ? "day until" : "days until"),
    noCountdown: "Nothing to count down to",
    noWeather: "No forecast right now",
    noSun: "Set LATITUDE and LONGITUDE",
    layoutProblem: "Layout",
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
    week: "Vecka",
    rain: "Regn",
    snow: "Snö",
    sleet: "Snöblandat regn",
    now: "nu",
    dryFor: (h: number) => `Uppehåll närmaste ${h} h`,
    everyone: "Alla",
    upcoming: "Kommande",
    noEvents: "Inget inplanerat",
    more: (n: number) => `+${n} till`,
    allDay: "heldag",
    lowBattery: "Lågt batteri",
    stale: "data från",
    unavailable: "otillgängligt",
    weather: "Väder",
    calendar: "Kalender",
    almanac: "Almanacka",
    electricity: "Elpris",
    nameDay: "Namnsdag",
    daylight: (h, m) => `${h} h ${m} min dagsljus`,
    daylightChange: (m) => (m > 0 ? `${m} min längre än igår` : `${-m} min kortare än igår`),
    notes: "Kom ihåg",
    noNotes: "Inget att komma ihåg",
    meals: "Middag",
    noMeals: "Ingen middag planerad",
    shopping: "Att handla",
    emptyList: "Listan är tom",
    noPrices: "Inga priser ännu",
    daysUntil: (n) => (n === 1 ? "dag till" : "dagar till"),
    noCountdown: "Inget att räkna ned till",
    noWeather: "Ingen prognos just nu",
    noSun: "Ange LATITUDE och LONGITUDE",
    layoutProblem: "Layout",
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
    week: "Uke",
    rain: "Regn",
    snow: "Snø",
    sleet: "Sludd",
    now: "nå",
    dryFor: (h: number) => `Opphold neste ${h} t`,
    everyone: "Alle",
    upcoming: "Kommende",
    noEvents: "Ingenting planlagt",
    more: (n: number) => `+${n} til`,
    allDay: "hele dagen",
    lowBattery: "Lavt batteri",
    stale: "data fra",
    unavailable: "utilgjengelig",
    weather: "Vær",
    calendar: "Kalender",
    almanac: "Almanakk",
    electricity: "Strømpris",
    nameDay: "Navnedag",
    daylight: (h, m) => `${h} t ${m} min dagslys`,
    daylightChange: (m) => (m > 0 ? `${m} min lengre enn i går` : `${-m} min kortere enn i går`),
    notes: "Husk",
    noNotes: "Ingenting å huske",
    meals: "Middag",
    noMeals: "Ingen middag planlagt",
    shopping: "Handleliste",
    emptyList: "Listen er tom",
    noPrices: "Ingen priser ennå",
    daysUntil: (n) => (n === 1 ? "dag til" : "dager til"),
    noCountdown: "Ingenting å telle ned til",
    noWeather: "Ingen prognose akkurat nå",
    noSun: "Angi LATITUDE og LONGITUDE",
    layoutProblem: "Layout",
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
    week: "KW",
    rain: "Regen",
    snow: "Schnee",
    sleet: "Schneeregen",
    now: "jetzt",
    dryFor: (h: number) => `Trocken in den nächsten ${h} Std.`,
    everyone: "Alle",
    upcoming: "Demnächst",
    noEvents: "Nichts geplant",
    more: (n: number) => `+${n} weitere`,
    allDay: "ganztägig",
    lowBattery: "Batterie schwach",
    stale: "Daten von",
    unavailable: "nicht verfügbar",
    weather: "Wetter",
    calendar: "Kalender",
    almanac: "Kalender",
    electricity: "Strompreis",
    nameDay: "Namenstag",
    daylight: (h, m) => `${h} Std. ${m} Min. Tageslicht`,
    daylightChange: (m) => (m > 0 ? `${m} Min. länger als gestern` : `${-m} Min. kürzer als gestern`),
    notes: "Nicht vergessen",
    noNotes: "Nichts zu merken",
    meals: "Abendessen",
    noMeals: "Kein Abendessen geplant",
    shopping: "Einkaufen",
    emptyList: "Die Liste ist leer",
    noPrices: "Noch keine Preise",
    daysUntil: (n) => (n === 1 ? "Tag bis" : "Tage bis"),
    noCountdown: "Kein Countdown",
    noWeather: "Gerade keine Vorhersage",
    noSun: "LATITUDE und LONGITUDE setzen",
    layoutProblem: "Layout",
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
  const lang = locale.toLowerCase().split("-")[0];
  return STRINGS[lang === "no" || lang === "nn" ? "nb" : lang] ?? STRINGS.en;
}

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
