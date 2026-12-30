import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig, fixtureFetch } from "../fixtures/index";
import { assign, EVERYONE, lanesFor } from "../src/people";
import { allocateRows, buildBoard } from "../src/render/board";
import { type CalendarData, type CalendarEvent, calendar } from "../src/sources/calendar";
import { collect } from "../src/sources/collect";
import { MemoryStore } from "../src/store";

const config = fixtureConfig();
const lanes = lanesFor(config, "Alla");
const ev = (title: string, calendar = "Familj", allDay = false): CalendarEvent => ({
  title,
  calendar,
  color: "black",
  allDay,
  start: "2026-12-09T10:00:00.000Z",
  end: "2026-12-09T11:00:00.000Z",
});

describe("assign", () => {
  it("uses a person's own calendar", () => {
    expect(assign(ev("Tandläkare", "Sam"), lanes)).toMatchObject({ lanes: ["Sam"], title: "Tandläkare" });
  });

  it("matches names as whole words, including possessive -s and non-ASCII letters", () => {
    expect(assign(ev("Fotboll Noah"), lanes).lanes).toEqual(["Noah"]);
    expect(assign(ev("Hämta Alvas cykel"), lanes).lanes).toEqual(["Alva"]);
    expect(assign(ev("Noahsark-utställning"), lanes).lanes).toEqual([EVERYONE]);
    const withAsa = lanesFor(fixtureConfig({ people: [{ name: "Åsa", color: "red" }] }), "Alla");
    expect(assign(ev("Kör Åsa till träningen"), withAsa).lanes).toEqual(["Åsa"]);
  });

  it("strips a leading name prefix and capitalises what remains", () => {
    expect(assign(ev("Alva: gympapåse"), lanes)).toMatchObject({ lanes: ["Alva"], title: "Gympapåse" });
    expect(assign(ev("Alva och Noah - tandläkare"), lanes)).toMatchObject({ lanes: ["Alva", "Noah"], title: "Tandläkare" });
  });

  it("sends events for nobody or everybody to the shared row", () => {
    expect(assign(ev("Middag hos grannarna"), lanes).lanes).toEqual([EVERYONE]);
    expect(assign(ev("Alva, Noah, Sam och Maja: julbord"), lanes)).toMatchObject({ lanes: [EVERYONE], title: "Julbord" });
  });

  it("marks all-day events and '!' titles as reminders", () => {
    expect(assign(ev("Gympapåse", "Familj", true), lanes).reminder).toBe(true);
    expect(assign(ev("!Ställ ut soptunnan"), lanes)).toMatchObject({ reminder: true, title: "Ställ ut soptunnan" });
    expect(assign(ev("Fotboll Noah"), lanes).reminder).toBe(false);
  });

  it("falls back to one row per calendar when nobody has a row of their own", () => {
    const noPeople = fixtureConfig({ people: [{ name: "Farmor", birthday: "1951-03-30" }] });
    expect(lanesFor(noPeople, "Alla").map((l) => l.name)).toEqual(["Familj", "Sam", "Alla"]);
  });
});

describe("buildBoard", () => {
  it("lays out today and tomorrow per person, and lists later days once", async () => {
    const answers = await collect([calendar()], { config, now: FIXTURE_NOW, store: new MemoryStore(), fetch: fixtureFetch });
    const { events } = answers.get("calendar")!.data as CalendarData;
    const board = buildBoard(events, config, FIXTURE_NOW, "Alla");
    const lane = (name: string) => board.lanes.find((l) => l.lane.name === name)!;

    expect(board.lanes.map((l) => l.lane.name)).toEqual(["Alva", "Noah", "Sam", "Maja", "Alla"]);
    expect(lane("Alva").today.map((i) => i.title)).toEqual(["Gympapåse", "Simskola Alva (bassäng B)"]);
    expect(lane("Noah").tomorrow[0]).toMatchObject({ title: "Utflykt, ta med matsäck", reminder: true });
    // past events of today are hidden (the 07:00 reminder and Sam's 08:00 meeting)
    expect(lane("Alla").today.some((i) => i.title.includes("soptunnan"))).toBe(false);
    expect(lane("Sam").today.map((i) => i.title)).toEqual(["Tandläkare"]);
    expect(lane("Maja").today).toEqual([]);

    const sat = board.upcoming.find((d) => d.date === "2026-12-12")!;
    expect(sat.items.map((i) => i.title)).toContain("Mormor hälsar på");
    const mon = board.upcoming.find((d) => d.date === "2026-12-14")!;
    expect(mon.items.some((i) => i.title === "Mormor hälsar på")).toBe(false); // continuing, not repeated
  });
});

describe("allocateRows", () => {
  it("gives every lane a row, then shares the rest without eating the reserve", () => {
    expect(allocateRows([3, 1, 2], 10_000, 50, 20, 0)).toEqual([3, 1, 2]);
    // room for 4 rows in total: 1 each + one extra to the first lane that needs it
    expect(allocateRows([3, 1, 2], 4 * 50 + 3 * 20, 50, 20, 0)).toEqual([2, 1, 1]);
    expect(allocateRows([3, 3], 2 * 70, 50, 20, 100)).toEqual([1, 1]);
  });
});
