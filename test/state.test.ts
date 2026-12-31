import { describe, expect, it } from "vitest";
import { FrameOptions, MAX_FRAMES } from "../src/frames";
import { LIMITS } from "../src/state/limits";
import { applyOp, emptyState, type Op, prune, StateError } from "../src/state/state";

const TODAY = "2026-12-09";
const run = (ops: Op[], state = emptyState()) => ops.reduce((s, op) => applyOp(s, op, TODAY).state, state);

describe("applyOp", () => {
  it("adds, numbers and removes notes", () => {
    let s = run([
      { op: "add_note", text: "  Ring   farmor " },
      { op: "add_note", text: "Gympapåse", person: "Alva", until: "2026-12-10" },
    ]);
    expect(s.notes).toEqual([
      { id: "n1", text: "Ring farmor" },
      { id: "n2", text: "Gympapåse", person: "Alva", until: "2026-12-10" },
    ]);
    expect(s.rev).toBe(2);
    s = run(
      [
        { op: "remove_note", id: "n1" },
        { op: "add_note", text: "Ny" },
      ],
      s,
    );
    expect(s.notes.map((n) => n.id)).toEqual(["n2", "n3"]);
    expect(run([{ op: "clear_notes", person: "alva" }], s).notes.map((n) => n.id)).toEqual(["n3"]);
    expect(run([{ op: "clear_notes" }], s).notes).toEqual([]);
  });

  it("does not change the state it was given", () => {
    const before = emptyState();
    applyOp(before, { op: "add_note", text: "x" }, TODAY);
    expect(before).toEqual(emptyState());
  });

  it("refuses what cannot be shown", () => {
    expect(() => applyOp(emptyState(), { op: "add_note", text: "  " }, TODAY)).toThrow(StateError);
    expect(() => applyOp(emptyState(), { op: "add_note", text: "x", until: "2026-12-01" }, TODAY)).toThrow(/past/);
    expect(() => applyOp(emptyState(), { op: "remove_note", id: "n9" }, TODAY)).toThrow(/No note/);
    expect(() => applyOp(emptyState(), { op: "set_countdown", title: "Jul", date: "2026-01-01" }, TODAY)).toThrow(/past/);
    expect(() => applyOp(emptyState(), { op: "set_meals", meals: [{ date: "2027-06-01", text: "x" }] }, TODAY)).toThrow(/between/);
    const full = run(Array.from({ length: LIMITS.notes }, (_, i) => ({ op: "add_note", text: `n ${i}` }) as Op));
    expect(() => applyOp(full, { op: "add_note", text: "one more" }, TODAY)).toThrow(/at most/);
  });

  it("keeps lists free of duplicates, whatever the case", () => {
    let s = run([
      { op: "set_list", list: "shopping", items: ["Mjölk", "Ägg", "mjölk"] },
      { op: "add_list_items", list: "shopping", items: ["ägg", "Smör"] },
    ]);
    expect(s.lists.shopping.items).toEqual(["Mjölk", "Ägg", "Smör"]);
    s = run([{ op: "remove_list_items", list: "shopping", items: ["MJÖLK", "finns inte"] }], s);
    expect(s.lists.shopping.items).toEqual(["Ägg", "Smör"]);
    expect(run([{ op: "add_list_items", list: "packing", items: ["Pass"] }], s).lists.packing.items).toEqual(["Pass"]);
  });

  it("merges meals by date and clears a date with an empty text", () => {
    const s = run([
      {
        op: "set_meals",
        meals: [
          { date: "2026-12-10", text: "Tacos" },
          { date: "2026-12-09", text: "Soppa" },
        ],
      },
      {
        op: "set_meals",
        meals: [
          { date: "2026-12-10", text: "" },
          { date: "2026-12-11", text: "Pizza" },
        ],
      },
    ]);
    expect(s.meals).toEqual({ "2026-12-09": "Soppa", "2026-12-11": "Pizza" });
  });

  it("keeps one countdown per title, soonest first", () => {
    const s = run([
      { op: "set_countdown", title: "Sportlov", date: "2027-03-01" },
      { op: "set_countdown", title: "Julafton", date: "2026-12-25" },
      { op: "set_countdown", title: "julafton", date: "2026-12-24" },
    ]);
    expect(s.countdowns).toEqual([
      { id: "julafton", title: "julafton", date: "2026-12-24" },
      { id: "sportlov", title: "Sportlov", date: "2027-03-01" },
    ]);
    expect(run([{ op: "remove_countdown", id: "Julafton" }], s).countdowns.length).toBe(1);
  });

  const board = (name: string, more: object = {}) => ({ name, rows: [], ...more });
  const plan = (always: string, ...times: string[]) => ({
    portrait: { always, times: times.map((layout, i) => ({ layout, from: `0${i}:00`, to: `0${i + 1}:00` })) },
  });

  it("keeps layouts by an id that stays when they are renamed", () => {
    const s = run([
      { op: "set_layout", layout: board("Lugn morgon") },
      { op: "set_layout", layout: board("Lugn morgon", { orientation: "landscape" }) },
      { op: "set_layout", id: "lugn-morgon", layout: board("Morning") },
      // An id of a standard layout is taken, also before anything has been saved there.
      { op: "set_layout", layout: board("Portrait") },
      { op: "set_layout", id: "portrait", layout: board("Ours") },
    ]);
    expect(Object.fromEntries(Object.entries(s.layouts).map(([id, l]) => [id, (l as { name: string }).name]))).toEqual({
      "lugn-morgon": "Morning",
      "lugn-morgon-2": "Lugn morgon",
      "portrait-2": "Portrait",
      portrait: "Ours",
    });
    for (const [op, error] of [
      [{ op: "set_layout", layout: board("morning") }, /called "morning" already/],
      [{ op: "set_layout", layout: board("  ") }, /needs a name/],
      [{ op: "set_layout", id: "attic", layout: board("X") }, /No layout/],
      [{ op: "set_layout", id: "constructor", layout: board("X") }, /No layout/],
      [{ op: "set_layout", id: "portrait", layout: board("X", { frame: "7" }) }, /another kind of frame/],
    ] as [Op, RegExp][])
      expect(() => run([op], s)).toThrow(error);
    const many = Array.from({ length: LIMITS.layouts }, (_, i): Op => ({ op: "set_layout", layout: board(`L${i}`) }));
    expect(() => run([...many, { op: "set_layout", layout: board("One more") }])).toThrow(/at most/);
  });

  it("lets several frames show one layout, and does not remove it from under them", () => {
    const s = run([
      { op: "set_layout", layout: board("Morning") },
      { op: "add_frame", frame: "kitchen", model: "L" },
      { op: "add_frame", frame: "hall", model: "L" },
      { op: "add_frame", frame: "office", model: "7" },
      { op: "set_frame", frame: "kitchen", shows: plan("portrait", "morning") },
      { op: "set_frame", frame: "hall", shows: plan("morning") },
    ]);
    expect(s.frames.hall).toMatchObject({ wakeTimes: ["06:00", "12:00", "17:00"], shows: plan("morning") });
    expect(() => run([{ op: "remove_layout", id: "morning" }], s)).toThrow(/shown by kitchen, hall/);
    const free = run(
      ["kitchen", "hall"].map((frame): Op => ({ op: "set_frame", frame, shows: {} })),
      s,
    );
    expect(run([{ op: "remove_layout", id: "morning" }], free).layouts).toEqual({});
    for (const [frame, shows, error] of [
      ["hall", plan("attic"), /no layout "attic"/],
      ["hall", plan("portrait", "attic"), /no layout "attic"/],
      ["hall", plan("landscape"), /another way to stand/],
      ["office", plan("morning"), /another kind of frame/],
      ["constructor", {}, /No frame called/],
    ] as const)
      expect(() => run([{ op: "set_frame", frame, shows }], s)).toThrow(error);
  });

  it("puts a standard layout back to how it came, also while it is shown", () => {
    const s = run([
      { op: "add_frame", frame: "hall", model: "L" },
      { op: "set_layout", id: "portrait", layout: board("Ours") },
    ]);
    expect(run([{ op: "remove_layout", id: "portrait" }], s).layouts).toEqual({});
    expect(() => run([{ op: "remove_layout", id: "landscape" }], s)).toThrow(/to remove/);
  });

  it("adds, changes and removes frames, and keeps what they show when their settings change", () => {
    let s = run([
      { op: "add_frame", frame: "kitchen", model: "L" },
      { op: "set_layout", layout: board("Morning") },
      { op: "set_frame", frame: "kitchen", shows: plan("morning") },
      { op: "set_frame", frame: "kitchen", options: FrameOptions.parse({ label: "Köket", wakeTimes: ["07:00"] }) },
    ]);
    expect(s.frames.kitchen).toMatchObject({ model: "L", label: "Köket", wakeTimes: ["07:00"], shows: plan("morning") });
    expect(() => run([{ op: "add_frame", frame: "kitchen", model: "7" }], s)).toThrow(/already/);
    s = run([{ op: "remove_frame", frame: "kitchen" }], s);
    expect(s.frames).toEqual({});
    const many = Array.from({ length: MAX_FRAMES }, (_, i): Op => ({ op: "add_frame", frame: `f${i}`, model: "L" }));
    expect(() => run([...many, { op: "add_frame", frame: "one-more", model: "L" }])).toThrow(/at most/);
  });
});

describe("prune", () => {
  it("drops expired notes, past dinners and countdowns that ran out", () => {
    const s = prune(
      {
        ...emptyState(),
        notes: [
          { id: "n1", text: "old", until: "2026-12-08" },
          { id: "n2", text: "today", until: TODAY },
          { id: "n3", text: "open" },
        ],
        meals: { "2026-12-08": "Igår", "2026-12-09": "Idag" },
        countdowns: [
          { id: "a", title: "A", date: "2026-12-01" },
          { id: "b", title: "B", date: TODAY },
        ],
      },
      TODAY,
    );
    expect(s.notes.map((n) => n.id)).toEqual(["n2", "n3"]);
    expect(s.meals).toEqual({ "2026-12-09": "Idag" });
    expect(s.countdowns.map((c) => c.id)).toEqual(["b"]);
  });
});
