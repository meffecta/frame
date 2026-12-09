import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch, fixtureFile } from "../fixtures/index";
import { parseConfig } from "../src/config";
import { almanacSource } from "../src/sources/almanac";
import { buildAgenda, calendarSource } from "../src/sources/calendar";
import { electricitySource } from "../src/sources/electricity";
import { collect } from "../src/sources/index";
import { type MetResponse, summarize } from "../src/sources/yr";
import { MemoryStore } from "../src/store";

const config = parseConfig(FIXTURE_CONFIG);
const tz = config.timezone;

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
  async function load() {
    return calendarSource.load({ config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch });
  }

  it("expands recurrences with overrides, EXDATEs and cancellations", async () => {
    const { events } = await load();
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
    const { events } = await load();
    const market = events.find((e) => e.title.startsWith("Julmarknad"))!;
    expect(market.start).toBe("2026-12-12T10:00:00.000Z"); // 11:00 Stockholm
  });

  it("builds a local-day agenda with all-day spans and midnight-crossing events", async () => {
    const { events } = await load();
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
    const broken = parseConfig({
      ...FIXTURE_CONFIG,
      CALENDARS: `${FIXTURE_CONFIG.CALENDARS}; Borta|green|https://fixture.invalid/missing.ics`,
    });
    const r = await calendarSource.load({ config: broken, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch });
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.warnings).toEqual(["Borta: HTTP 404"]);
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
    const a = await almanacSource.load({ config, now: FIXTURE_NOW, store, fetch: counting });
    expect(a.days["2026-12-09"]).toEqual({ date: "2026-12-09", names: ["Anna"], red: false });
    expect(a.days["2026-12-10"]).toMatchObject({ names: ["Malin", "Malena"], flagDay: "Nobeldagen" });
    expect(a.days["2026-12-13"].red).toBe(true);
    await almanacSource.load({ config, now: FIXTURE_NOW, store, fetch: counting });
    expect(fetches).toBe(1);
  });

  it("is only for Swedish frames, and says nothing elsewhere", () => {
    expect(almanacSource.disabledReason(parseConfig({ LOCALE: "en-GB" }))).toBeTruthy();
    expect(almanacSource.disabledReason(config)).toBeUndefined();
    expect(almanacSource.optional).toBe(true);
  });
});

describe("electricity", () => {
  it("averages the quarter hours into 24 local hours in öre", async () => {
    const e = await electricitySource.load({ config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch });
    expect(e).toMatchObject({ area: "SE3", date: "2026-12-09" });
    expect(e.hours).toHaveLength(24);
    const quarters = (JSON.parse(fixtureFile("electricity-2026-12-09.json")) as { SEK_per_kWh: number }[]).slice(0, 4);
    expect(e.hours[0]).toBeCloseTo((quarters.reduce((sum, q) => sum + q.SEK_per_kWh, 0) / 4) * 100, 1);
  });

  it("needs a bidding zone", () => {
    expect(electricitySource.disabledReason(parseConfig({}))).toMatch(/ELECTRICITY_AREA/);
    expect(parseConfig({ ELECTRICITY_AREA: "se4" }).electricityArea).toBe("SE4");
    expect(parseConfig({ ELECTRICITY_AREA: "NO1" }).problems.join()).toMatch(/ELECTRICITY_AREA/);
  });
});

describe("collect", () => {
  it("falls back to the last good result when a source fails", async () => {
    const store = new MemoryStore();
    const ok = await collect({ config, now: FIXTURE_NOW, store, fetch: fixtureFetch });
    expect(ok.status.weather.state).toBe("ok");

    const failing: typeof fetch = async () => new Response("down", { status: 503 });
    const later = new Date(FIXTURE_NOW.getTime() + 2 * 3_600_000); // past the cached Expires
    const r = await collect({ config, now: later, store, fetch: failing });
    expect(r.status.weather.state).toBe("stale");
    expect(r.data.weather?.stale).toBe(true);
    expect(r.status.calendar.state).toBe("stale");
  });

  it("reports disabled sources with the missing setting", async () => {
    const r = await collect({ config: parseConfig({ TIMEZONE: "UTC" }), now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch });
    expect(r.status.weather).toMatchObject({ state: "disabled" });
    expect(r.status.calendar).toMatchObject({ state: "disabled", reason: "set CALENDARS" });
  });
});
