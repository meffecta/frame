import { describe, expect, it } from "vitest";
import { changesTo, type Draft, draftOf, isChanged, moved } from "../editor/content";
import { FIXTURE_SETTINGS } from "../fixtures/index";
import { ContentInput, type ContentView, contentToStore, contentView } from "../src/editor/content";
import { type BoardState, emptyState } from "../src/state/state";

const TODAY = "2026-12-09";
const stored: BoardState = {
  ...emptyState(),
  settings: FIXTURE_SETTINGS,
  notes: [{ id: "n1", text: "Water the plants", until: "2026-12-12" }],
  lists: { shopping: { items: ["Milk", "Eggs"] } },
  meals: { "2026-12-10": "Tacos" },
  countdowns: [{ id: "trip", title: "The trip", date: "2027-03-01" }],
};
const opened: ContentView = contentView(stored, TODAY);
const filledIn = (change: (d: Draft) => Partial<Draft>) => {
  const draft = draftOf(opened);
  return { ...draft, ...change(draft) };
};
const sent = (change: (d: Draft) => Partial<Draft>) => changesTo(opened, filledIn(change)).content;

describe("the content as it is filled in", () => {
  it("sends nothing when nothing has been changed", () => {
    expect(isChanged(opened, draftOf(opened))).toBe(false);
    expect(changesTo(opened, draftOf(opened))).toEqual({ content: {}, before: {} });
  });

  it("sends only the part that was changed, and how it was", () => {
    const { content, before } = changesTo(
      opened,
      filledIn(() => ({ meals: { "2026-12-10": "Soup" } })),
    );
    expect(content).toEqual({ meals: { "2026-12-10": "Soup" } });
    expect(before).toEqual({ meals: opened.meals });
  });

  it("is stored as it was filled in, and a calendar keeps the address it has", () => {
    const content = ContentInput.parse(
      sent((d) => ({
        people: [...d.people, { name: " Lisa ", birthday: "2018-01-14" }],
        calendars: [...d.calendars, { id: "c9", name: "Work", color: "red", url: " webcal://calendar.example/x.ics " }],
        notes: [...d.notes, { text: "Call", person: "Lisa", until: "" }],
      })),
    );
    const now = contentToStore(content, stored);
    expect(now.settings?.people.at(-1)).toEqual({ name: "Lisa", birthday: "2018-01-14" });
    expect(now.settings?.calendars.map((c) => c.url)).toEqual([
      ...stored.settings.calendars.map((c) => c.url),
      "https://calendar.example/x.ics",
    ]);
    expect(now.notes).toEqual([...stored.notes, { id: "n2", text: "Call", person: "Lisa" }]);
    expect(now.settings).toMatchObject({ place: stored.settings.place, timezone: stored.settings.timezone });
  });

  it("takes what comes back beside the other notes, and gives it back the same", () => {
    const line = { text: " Bins ", who: ["Alva", "Noah"], every: 2, unit: "week", days: [4, 1], from: "2026-12-10", until: "" } as const;
    const recurring = [
      { ...line, who: [...line.who], days: [...line.days] },
      { ...line, who: ["Sam"], days: [], unit: "month" as const, every: 1, until: "2027-06-30" },
      { ...line, text: "", who: [], days: [] },
    ];
    const now = contentToStore(ContentInput.parse(sent(() => ({ recurring }))), stored);
    expect(now.notes).toEqual([
      ...stored.notes,
      { id: "n2", text: "Bins", repeat: { from: "2026-12-10", every: 2, unit: "week", days: [1, 4] }, turns: ["Alva", "Noah"] },
      { id: "n3", text: "Bins", person: "Sam", repeat: { from: "2026-12-10", every: 1, unit: "month" }, until: "2027-06-30" },
    ]);
    const again = contentView({ ...stored, ...now }, TODAY);
    expect(draftOf(again).notes).toHaveLength(1);
    expect(changesTo(again, draftOf(again)).content).toEqual({});
  });

  it("keeps the order the lines are put in", () => {
    expect([0, 1, 2].map((to) => moved(["a", "b", "c"], 0, to).join(""))).toEqual(["abc", "bac", "bca"]);
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    const last = stored.settings.people.length - 1;
    const now = contentToStore(ContentInput.parse(sent((d) => ({ people: moved(d.people, last, 0) }))), stored);
    expect(now.settings?.people).toEqual(moved(stored.settings.people, last, 0));
  });

  it("leaves out lines with nothing in them", () => {
    expect(
      sent((d) => ({
        people: [...d.people, { name: " ", birthday: "" }],
        calendars: [...d.calendars, { id: "c9", name: "", color: "black", url: "" }],
        networks: [...d.networks, { id: "w9", name: "", password: "" }],
        countdowns: [...d.countdowns, { title: "", date: "" }],
        notes: [...d.notes, { text: "", person: "", until: "" }],
        lists: [...d.lists, { title: "", items: "\n" }],
      })),
    ).toEqual({});
  });

  it.each<[string, (d: Draft) => Partial<Draft>]>([
    ["One of the people has no name", () => ({ people: [{ name: "", birthday: "2018-01-14" }] })],
    ['The calendar "Work" has no address', () => ({ calendars: [{ id: "c9", name: "Work", color: "red", url: "" }] })],
    ["One of the WiFi networks has no name", () => ({ networks: [{ id: "w9", name: "", password: "long enough" }] })],
    [
      'The password for "Guests" is not 8 to 63 plain letters, digits and signs',
      () => ({ networks: [{ id: "w9", name: "Guests", password: "short" }] }),
    ],
    ['"Easter" has no date', () => ({ countdowns: [{ title: "Easter", date: "" }] })],
    ['"Bins" has no first day', () => ({ recurring: [{ text: "Bins", who: [], every: 1, unit: "day", days: [], from: "", until: "" }] })],
    ['"Bins" has no weekday', () => ({ recurring: [{ text: "Bins", who: [], every: 1, unit: "week", days: [], from: TODAY, until: "" }] })],
    ["One of the lists has no name", () => ({ lists: [{ title: "", items: "Milk" }] })],
    ["The place needs its longitude, a number such as 18.07", () => ({ place: { name: "", lat: "59,33", lon: "" } })],
  ])("says what is missing: %s", (message, change) => {
    expect(() => sent(change)).toThrow(message);
  });

  it("takes a decimal comma, and names a new list after its title", () => {
    expect(sent(() => ({ place: { name: "", lat: "59,33", lon: "18.07" } })).settings?.place).toEqual({ lat: 59.33, lon: 18.07 });
    const lists = sent((d) => ({
      lists: [
        ...d.lists,
        { title: "Åka skidor!", items: "Pjäxor\n\n Vantar " },
        { title: "Shopping", items: "" },
        { title: "買い物", items: "" },
      ],
    })).lists;
    expect(lists).toEqual({
      shopping: { items: ["Milk", "Eggs"] },
      "aka-skidor": { title: "Åka skidor!", items: ["Pjäxor", "Vantar"] },
      "shopping-2": { title: "Shopping", items: [] },
      list: { title: "買い物", items: [] },
    });
  });
});
