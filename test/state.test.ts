import { describe, expect, it } from "vitest";
import { FrameOptions, MAX_FRAMES } from "../src/frames";
import { applyOp, emptyState, LIMITS, type Op, prune, StateError } from "../src/state/state";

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

  it("stores and resets a layout for each way the frame can stand", () => {
    const s = run([
      { op: "set_layout", frame: "frame", orientation: "portrait", layout: { rows: [] } },
      { op: "add_frame", frame: "hall", model: "L" },
      { op: "set_layout", frame: "hall", orientation: "landscape", layout: { rows: [1] } },
    ]);
    const layouts = (x: typeof s) => Object.fromEntries(Object.entries(x.frames).map(([name, f]) => [name, f.layouts]));
    expect(layouts(s)).toEqual({ frame: { portrait: { rows: [] } }, hall: { landscape: { rows: [1] } } });
    expect(layouts(run([{ op: "reset_layout", frame: "frame", orientation: "portrait" }], s))).toEqual({
      frame: {},
      hall: { landscape: { rows: [1] } },
    });
    expect(() => run([{ op: "set_layout", frame: "constructor", orientation: "portrait", layout: {} }], s)).toThrow(/No frame called/);
  });

  it("adds, changes and removes frames, and keeps their layouts when their settings change", () => {
    const layout = { rows: [] };
    let s = run([
      { op: "add_frame", frame: "kitchen", model: "L" },
      { op: "set_layout", frame: "kitchen", orientation: "portrait", layout },
      { op: "set_frame", frame: "kitchen", options: FrameOptions.parse({ label: "Köket", wakeTimes: ["07:00"] }) },
    ]);
    expect(s.frames.kitchen).toMatchObject({ model: "L", label: "Köket", wakeTimes: ["07:00"], layouts: { portrait: layout } });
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
