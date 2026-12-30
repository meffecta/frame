import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, FIXTURE_SETTINGS, fixtureConfig, fixtureFetch, fixtureFile } from "../fixtures/index";
import { Calendar } from "../src/content";
import type { SourceRequest } from "../src/kit/source";
import { almanac } from "../src/sources/almanac";
import { buildAgenda, calendar, expandIcs } from "../src/sources/calendar";
import { collect } from "../src/sources/collect";
import { electricity } from "../src/sources/electricity";
import { quote, swedish } from "../src/sources/quote";
import { PROVERBS, QUOTES } from "../src/sources/quotes-sv";
import { type MetResponse, summarize, weather } from "../src/sources/weather";
import { MemoryStore } from "../src/store";
import { addDays } from "../src/time";

const config = fixtureConfig();
const tz = config.timezone;
/** Load one source as the board does. */
async function load<T>(request: SourceRequest<T>, over: Partial<Parameters<typeof collect>[1]> = {}): Promise<T> {
  const a = (await collect([request], { config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch, ...over })).get(
    request.key,
  )!;
  if (a.data === undefined) throw new Error(JSON.stringify(a.status));
  return a.data as T;
}

describe("yr summarize", () => {
  const w = summarize(JSON.parse(fixtureFile("yr-compact.json")) as MetResponse, FIXTURE_NOW, tz);

  it("picks the current hour", () => {
    expect(w.now.time).toBe("2026-12-09T08:00:00Z");
    expect(typeof w.now.temp).toBe("number");
    expect(w.now.symbol).toBeTruthy();
  });

  it("returns the next 12 hours hourly, starting with the current hour", () => {
    expect(w.hours).toHaveLength(12);
    expect(w.hours[0].time).toBe("2026-12-09T08:00:00Z");
    expect(w.hours[11].time).toBe("2026-12-09T19:00:00Z");
    expect(w.hours.slice(0, 4).map((h) => h.precip)).toEqual([0.3, 0.2, 0.1, 0]);
  });

  it("groups days by local date starting today", () => {
    expect(w.days[0].date).toBe("2026-12-09");
    expect(w.days.length).toBeGreaterThanOrEqual(8);
    for (const d of w.days) expect(d.max).toBeGreaterThanOrEqual(d.min);
  });
});

describe("calendar", () => {
  it("expands recurrences with overrides, EXDATEs and cancellations", async () => {
    const { events } = await load(calendar());
    const titles = events.map((e) => `${e.start.slice(0, 16)} ${e.title}`);
    // the overridden occurrence replaces the 17:30 instance (18:00 local = 17:00Z)
    expect(titles).toContain("2026-12-09T17:00 Simskola Alva (bassäng B)");
    expect(titles.filter((t) => t.includes("Simskola")).length).toBe(1);
    // EXDATE removes Friday's pickup: Wed 9, Thu 10, Mon 14, Tue 15 remain
    expect(titles.some((t) => t.startsWith("2026-12-11") && t.includes("Hämta"))).toBe(false);
    expect(titles.filter((t) => t.includes("Hämta")).length).toBe(4);
    // the cancelled occurrence is dropped
    expect(titles.some((t) => t.includes("Bokcirkel"))).toBe(false);
    expect(titles.some((t) => t.includes("Utanför fönstret"))).toBe(false);
  });

  it("reads floating times in the configured zone", async () => {
    const { events } = await load(calendar());
    const market = events.find((e) => e.title.startsWith("Julmarknad"))!;
    expect(market.start).toBe("2026-12-12T10:00:00.000Z"); // 11:00 Stockholm
  });

  it("builds a local-day agenda with all-day spans and midnight-crossing events", async () => {
    const { events } = await load(calendar());
    const agenda = buildAgenda(events, "2026-12-09", 7, tz);
    const day = (d: string) => agenda.find((a) => a.date === d)!.items;

    expect(day("2026-12-12").map((i) => i.event.title)).toContain("Mormor hälsar på");
    expect(day("2026-12-14").find((i) => i.event.title === "Mormor hälsar på")?.continued).toBe(true);
    expect(day("2026-12-15").some((i) => i.event.title === "Mormor hälsar på")).toBe(false);

    const flightStart = day("2026-12-14").find((i) => i.event.title.startsWith("Flyg"))!;
    expect(flightStart.startTime).toBe("23:30");
    const flightCont = day("2026-12-15").find((i) => i.event.title.startsWith("Flyg"))!;
    expect(flightCont).toMatchObject({ continued: true, startTime: undefined, endTime: "01:30" });
  });

  it("keeps working when one feed fails", async () => {
    const broken = fixtureConfig({
      calendars: [...FIXTURE_SETTINGS.calendars, { id: "c3", name: "Borta", color: "green", url: "https://fixture.invalid/missing.ics" }],
    });
    const r = await load(calendar(), { config: broken });
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.warnings).toEqual(["Borta: HTTP 404"]);
  });

  it("never says the address of a calendar, whatever goes wrong", async () => {
    const secret = "https://calendar.example/private-SECRET/basic.ics";
    const failing =
      (what: () => Response): typeof fetch =>
      async (...a) =>
        String(a[0]) === secret ? what() : fixtureFetch(...a);
    const both = fixtureConfig({
      calendars: [...FIXTURE_SETTINGS.calendars, { id: "c3", name: "Hemlig", color: "green", url: secret }],
    });
    const refused = failing(() => {
      throw new TypeError(`Failed to parse URL from ${secret}`);
    });
    expect((await load(calendar(), { config: both, fetch: refused })).warnings).toEqual(["Hemlig: no answer"]);
    const page = failing(() => new Response(`<html>${secret}</html>`));
    expect((await load(calendar(), { config: both, fetch: page })).warnings).toEqual(["Hemlig: not a calendar"]);
    const r = Calendar.safeParse({ id: "c3", name: "Hemlig", color: "green", url: "https://calendar.example:99999/private-SECRET" });
    expect(r.success).toBe(false);
    expect(r.error!.message).not.toMatch(/SECRET/);
  });
});

describe("a calendar that somebody else has written in", () => {
  const event = (uid: string, ...lines: string[]) =>
    ["BEGIN:VEVENT", `UID:${uid}`, "DURATION:PT1H", `SUMMARY:${uid}`, ...lines, "END:VEVENT"].join("\r\n");
  const feed = (...events: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n");
  const from = Date.parse("2026-12-09T00:00:00Z");
  const expand = (...events: string[]) =>
    expandIcs(feed(...events), { id: "c1", name: "Familj", color: "black", url: "" }, from, from + 7 * 86_400_000, "Europe/Stockholm");
  const GOOD = [event("Simskola", "DTSTART:20261209T160000Z"), event("Frukost", "DTSTART:20150101T060000Z", "RRULE:FREQ=DAILY")];
  const titles = (events: { title: string }[]) => [...new Set(events.map((e) => e.title))].sort();

  it.each([
    "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
    "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;UNTIL=20270101T000000Z",
    "FREQ=HOURLY;BYMONTH=2;BYMONTHDAY=30",
    "FREQ=MINUTELY;BYMONTH=2;BYMONTHDAY=31",
    "FREQ=SECONDLY;BYMONTH=4;BYMONTHDAY=31",
    "FREQ=DAILY;BYMONTH=13",
    "FREQ=WEEKLY;BYMONTHDAY=1",
    "FREQ=MONTHLY;BYDAY=9MO",
  ])("leaves out an event that repeats on impossible dates, and only that one: %s", (rule) => {
    const r = expand(GOOD[0], event("Omöjlig", "DTSTART:20260101T080000Z", `RRULE:${rule}`), GOOD[1]);
    expect(titles(r.events)).toEqual(["Frukost", "Simskola"]);
    expect(r.events).toHaveLength(8);
    expect(r.skipped).toBe(1);
  });

  it("leaves out an event without a date", () => {
    expect(expand(event("Tom"), ...GOOD)).toMatchObject({ skipped: 1, events: { length: 8 } });
  });

  it("does not let one event fill the board", () => {
    const { events } = expand(event("Jämt", "DTSTART:20261209T000000Z", "RRULE:FREQ=SECONDLY"), ...GOOD);
    expect(events.filter((e) => e.title === "Jämt")).toHaveLength(100);
    expect(titles(events)).toEqual(["Frukost", "Jämt", "Simskola"]);
  });

  it("gives up in time on a feed that is full of them", () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      event(`x${i}`, "DTSTART:20260101T080000Z", "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30"),
    );
    const started = performance.now();
    const { events, skipped } = expand(GOOD[1], ...many);
    expect(events).toHaveLength(7);
    expect(skipped).toBe(300);
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});

describe("almanac", () => {
  it("gives name days, red days and flag days, and fetches a month only once", async () => {
    const store = new MemoryStore();
    let fetches = 0;
    const counting: typeof fetch = (...a) => {
      fetches++;
      return fixtureFetch(...a);
    };
    const a = await load(almanac(), { store, fetch: counting });
    expect(a.days["2026-12-09"]).toEqual({ date: "2026-12-09", names: ["Anna"], red: false });
    expect(a.days["2026-12-10"]).toMatchObject({ names: ["Malin", "Malena"], flagDay: "Nobeldagen" });
    expect(a.days["2026-12-13"].red).toBe(true);
    await load(almanac(), { store, fetch: counting });
    expect(fetches).toBe(1);
  });

  it("is only for Swedish frames, and says nothing elsewhere", () => {
    expect(almanac.spec.requires?.(fixtureConfig({ locale: "en-GB" }))).toBeTruthy();
    expect(almanac.spec.requires?.(config)).toBeUndefined();
    expect(almanac.spec.quiet).toBe(true);
  });
});

describe("electricity", () => {
  it("averages the quarter hours into 24 local hours in öre", async () => {
    const e = await load(electricity());
    expect(e).toMatchObject({ area: "SE3", date: "2026-12-09" });
    expect(e.hours).toHaveLength(24);
    const quarters = (JSON.parse(fixtureFile("electricity-2026-12-09.json")) as { SEK_per_kWh: number }[]).slice(0, 4);
    expect(e.hours[0]).toBeCloseTo((quarters.reduce((sum, q) => sum + q.SEK_per_kWh, 0) / 4) * 100, 1);
  });

  it("needs a bidding zone", async () => {
    const status = async (area?: string) => {
      const c = fixtureConfig({ sources: area ? { electricity: { area } } : {} });
      return (await collect([electricity()], { config: c, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch })).get(
        "electricity",
      )!.status;
    };
    expect(await status()).toEqual({ state: "off", reason: "set electricity area" });
    expect(await status("NO1")).toEqual({ state: "off", reason: "electricity area is not valid" });
    expect(await status("SE3")).toMatchObject({ state: "ok" });
  });

  it("does not pass off yesterday's prices as today's", async () => {
    const store = new MemoryStore();
    await load(electricity(), { store });
    const tomorrow = { store, now: new Date(FIXTURE_NOW.getTime() + 16 * 3_600_000) };
    await expect(load(electricity(), tomorrow)).rejects.toThrow(/failed/);
  });
});

describe("collect", () => {
  it("falls back to the last good answer when a source fails", async () => {
    const store = new MemoryStore();
    const all = [weather(), calendar()];
    const ok = await collect(all, { config, now: FIXTURE_NOW, store, fetch: fixtureFetch });
    expect(ok.get("weather")!.status.state).toBe("ok");

    const failing: typeof fetch = async () => new Response("down", { status: 503 });
    const later = new Date(FIXTURE_NOW.getTime() + 2 * 3_600_000); // past the cached Expires
    const r = await collect(all, { config, now: later, store, fetch: failing });
    expect(r.get("weather")).toMatchObject({
      status: { state: "stale", loadedAt: FIXTURE_NOW.toISOString() },
      data: ok.get("weather")!.data,
    });
    expect(r.get("calendar")!.status.state).toBe("stale");
    const nextDay = new Date(FIXTURE_NOW.getTime() + 25 * 3_600_000);
    expect((await collect(all, { config, now: nextDay, store, fetch: failing })).get("weather")).toMatchObject({
      status: { state: "failed" },
    });
  });

  it("says which setting is missing", async () => {
    const bare = {
      config: fixtureConfig({ place: undefined, calendars: [] }),
      now: FIXTURE_NOW,
      store: new MemoryStore(),
      fetch: fixtureFetch,
    };
    const r = await collect([weather(), calendar()], bare);
    expect(r.get("weather")!.status).toEqual({ state: "off", reason: "set the place" });
    expect(r.get("calendar")!.status).toEqual({ state: "off", reason: "add a calendar" });
    const anonymous = { ...bare, config: fixtureConfig({ sources: { weather: { contact: " " } } }) };
    expect((await collect([weather()], anonymous)).get("weather")!.status).toEqual({
      state: "off",
      reason: "set contact for the weather service",
    });
  });
});

describe("quote of the day", () => {
  const answer = (quote: string, authorName = "Seneca", authorId = 7) => Response.json({ quote, authorName, authorId });

  const speaking = (locale: string) => fixtureConfig({ locale });
  const english = speaking("en-GB");

  it("comes in the board's language, and in English when there is none in it", async () => {
    expect(await load(quote())).toMatchObject({ language: "sv" });
    expect(await load(quote(), { config: speaking("de-DE") })).toMatchObject({ language: "de", author: "Dante Alighieri" });
    expect(await load(quote(), { config: speaking("nb-NO") })).toMatchObject({ language: "en" });
  });

  it("is fetched once a day", async () => {
    let calls = 0;
    const over = { store: new MemoryStore(), fetch: (async () => answer(`Quote ${++calls}.`)) as typeof fetch };
    const at = (time: string) => load(quote(), { config: english, ...over, now: new Date(time) });
    expect((await at("2026-12-09T08:00:00Z")).text).toBe("Quote 1.");
    expect((await at("2026-12-09T20:00:00Z")).text).toBe("Quote 1.");
    expect((await at("2026-12-09T23:30:00Z")).text).toBe("Quote 2."); // past midnight in Stockholm
  });

  it("passes over what is long, by nobody in particular, not in the typefaces or not for children", async () => {
    const answers = [
      answer("We are fucking going."),
      answer("So ein Scheiß."),
      answer("x".repeat(200)),
      answer("A saying.", "Unknown", 0),
      answer("Short.", "Stanisław Lec"),
      answer(' "Good\n one." '),
    ];
    const got = await load(quote(), { config: english, fetch: (async () => answers.shift()!) as typeof fetch });
    expect(got.text).toBe("Good one.");
  });

  it("has nothing against words that only look bad", async () => {
    for (const text of ["Class is a passing thing.", "The assassin passed.", "Dickens wrote it."]) {
      expect((await load(quote(), { config: english, fetch: (async () => answer(text)) as typeof fetch })).text).toBe(text);
    }
  });

  it("gives up after a few tries", async () => {
    let calls = 0;
    const never = (async () => answer("x".repeat(200 + calls++))) as typeof fetch;
    await expect(load(quote(), { config: english, fetch: never })).rejects.toThrow("no short quote");
    expect(calls).toBeLessThan(10);
  });

  it("goes through every Swedish one before any comes back", () => {
    const n = PROVERBS.length + QUOTES.length;
    const days = Array.from({ length: n }, (_, i) => swedish(addDays("2026-12-09", i)).text);
    expect(new Set(days).size).toBe(n);
    for (const text of days) expect(text.length).toBeLessThanOrEqual(160);
  });
});
