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
  },
};

export function strings(locale: string): Strings {
  const lang = locale.toLowerCase().split("-")[0];
  return STRINGS[lang === "no" || lang === "nn" ? "nb" : lang] ?? STRINGS.en;
}
