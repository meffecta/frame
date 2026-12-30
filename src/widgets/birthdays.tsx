import { Dot, defineWidget, Empty, LINE_H, Line, T, tight, z } from "../kit";

/** Width of a character as a share of the type size, at a guess: text cannot be measured before layout. */
const CHAR = 0.55;

interface Birthday {
  name: string;
  /** Days left. 0 is today. */
  days: number;
  /** What they turn. Unknown when the year given is not in the past. */
  age?: number;
}

/** The next time a birthday comes round, today included. Someone born on 29 February has it on the 28th in other years. */
export function nextBirthday({ name, date }: { name: string; date: string }, today: string): Birthday {
  const [born, month, day] = date.split("-").map(Number);
  const start = Date.parse(today);
  const year = Number(today.slice(0, 4));
  const inYear = (y: number) => Date.UTC(y, month - 1, Math.min(day, new Date(Date.UTC(y, month, 0)).getUTCDate()));
  const next = inYear(year) >= start ? year : year + 1;
  return {
    name: name.trim(),
    days: Math.round((inYear(next) - start) / 86_400_000),
    ...(next > born ? { age: next - born } : {}),
  };
}

/** Whose birthday is next, and congratulations on the day. */
export const birthdays = defineWidget({
  type: "birthdays",
  name: "Birthdays",
  group: "Family",
  description: "Days left to the next birthday in the family. On the day it congratulates.",
  options: {
    birthdays: z
      .array(
        z
          .object({
            name: z.string().min(1).max(30).describe("Whose birthday it is.").meta({ title: "Name" }),
            date: z.iso.date().describe("The day they were born.").meta({ title: "Born" }),
          })
          .strict(),
      )
      .max(40)
      .default([])
      .describe("Everyone's name and date of birth, in any order.")
      .meta({ title: "Birthdays" }),
    age: z.boolean().default(true).describe("Say how old they turn.").meta({ title: "Age" }),
  },
  row: { height: 190 },
  words: {
    en: {
      until: (days: number) => (days === 1 ? "day until" : "days until"),
      turns: (name: string, age: number) => `${name} turns ${age}`,
      birthday: (name: string) => `${name}'s birthday`,
      congratulations: (names: string) => `Happy birthday ${names}!`,
      today: (age: number) => `${age} ${age === 1 ? "year" : "years"} old today`,
      none: "No birthdays added yet",
    },
    sv: {
      until: (days) => (days === 1 ? "dag till" : "dagar till"),
      turns: (name, age) => `${name} fyller ${age}`,
      birthday: (name) => `${name}${/[sxz]$/i.test(name) ? "" : "s"} födelsedag`,
      congratulations: (names) => `Grattis ${names}!`,
      today: (age) => `${age} år idag`,
      none: "Inga födelsedagar inlagda",
    },
    nb: {
      until: (days) => (days === 1 ? "dag til" : "dager til"),
      turns: (name, age) => `${name} fyller ${age}`,
      birthday: (name) => `${name}${/[sxz]$/i.test(name) ? "'" : "s"} bursdag`,
      congratulations: (names) => `Gratulerer ${names}!`,
      today: (age) => `${age} år i dag`,
      none: "Ingen bursdager lagt inn",
    },
    de: {
      until: (days) => (days === 1 ? "Tag bis" : "Tage bis"),
      turns: (name, age) => `${name} wird ${age}`,
      birthday: (name) => `${name}${/[sßxz]$/i.test(name) ? "’" : "s"} Geburtstag`,
      congratulations: (names) => `Alles Gute, ${names}!`,
      today: (age) => `Heute ${age} ${age === 1 ? "Jahr" : "Jahre"} alt`,
      none: "Noch keine Geburtstage",
    },
  },
  render({ options, rect, ctx, t }) {
    const { config, today, accent } = ctx;
    const all = options.birthdays.map((b) => nextBirthday(b, today));
    if (all.length === 0) return <Empty text={t.none} />;
    // One day at a time. Those who share it are shown together.
    const days = Math.min(...all.map((b) => b.days));
    const next = all.filter((b) => b.days === days).sort((a, b) => a.name.localeCompare(b.name, config.locale));
    const colorOf = (name: string) => config.people.find((p) => p.name.toLocaleLowerCase() === name.toLocaleLowerCase())?.color;
    const says = (b: Birthday) => (options.age && b.age ? t.turns(b.name, b.age) : t.birthday(b.name));

    const color = next.length === 1 ? colorOf(next[0].name) : undefined;
    const names = new Intl.ListFormat(config.locale, { type: "conjunction" }).format(next.map((b) => b.name));
    const alone = next.length === 1 ? next[0] : undefined;

    if (days === 0) {
      // No large number on the day: it would be read as days left.
      const text = t.congratulations(names);
      const ages = !options.age ? "" : !alone ? next.map(says).join(", ") : alone.age ? t.today(alone.age) : "";
      const under = rect.h >= T.body + LINE_H ? ages : "";
      const size = Math.max(
        T.body,
        Math.min(72, Math.floor((rect.h - (under ? LINE_H : 0)) / 1.15), Math.floor(rect.w / (text.length * CHAR))),
      );
      return (
        <div
          style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: rect.w, height: rect.h, overflow: "hidden" }}
        >
          <div style={{ display: "flex", lineHeight: 1.15, letterSpacing: tight(size, 0.03, ctx) }}>
            <Line text={text} size={size} weight={600} color={accent} />
          </div>
          {under ? (
            <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
              <Line text={under} />
            </div>
          ) : null}
        </div>
      );
    }

    const big = Math.min(120, rect.h);
    return (
      <div style={{ display: "flex", alignItems: "center", width: rect.w, height: rect.h, overflow: "hidden" }}>
        <div
          style={{ fontSize: big, fontWeight: 500, lineHeight: 1, letterSpacing: tight(big, 0.05, ctx), color: accent, marginRight: 20 }}
        >
          {String(days)}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, width: 0 }}>
          <div style={{ fontSize: T.small, fontWeight: 400 }}>{t.until(days)}</div>
          <div style={{ display: "flex", alignItems: "center" }}>
            {color ? (
              <div style={{ display: "flex", marginRight: 14 }}>
                <Dot color={color} />
              </div>
            ) : null}
            <Line text={alone ? says(alone) : t.birthday(names)} weight={600} />
          </div>
        </div>
      </div>
    );
  },
});
