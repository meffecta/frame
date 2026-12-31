import { afterEach, describe, expect, it, vi } from "vitest";
import { parseLayout } from "../src/layout/schema";
import { applyOp, type BoardState, emptyState, misplaced } from "../src/state/state";
import { migration, STATE } from "../src/worker/migrate";

/** The one-time copy from the Worker's secrets and the old storage. */
const env = {
  TIMEZONE: "Europe/Stockholm",
  LOCALE: "sv-SE",
  LATITUDE: "59.91391",
  LONGITUDE: "10.7522",
  LOCATION_NAME: "Oslo",
  WAKE_TIMES: "6:00, 12:00,17:30",
  PEOPLE: "Alva|red; Noah",
  CALENDARS: "Familj|black|https://fixture.invalid/family.ics; https://fixture.invalid/other.ics",
  CALENDAR_DAYS: "9",
  MET_USER_AGENT: "my-frame/1.0 me@example.com",
  ELECTRICITY_AREA: "se3",
  AUTO_ROTATION: "false",
  FRAME_USER: "Frame",
  FRAME_PASSWORD: "s3cret-enough",
  FRAME: {},
};
const json = (value: unknown) => ({ value: JSON.stringify(value) });
const widgets = (...w: object[]) => ({ rows: [{ height: "fill", widgets: w }] });
const old = () =>
  new Map<string, unknown>([
    [
      "state",
      {
        rev: 7,
        notes: [{ id: "n1", text: "Vattna" }],
        lists: { shopping: { items: ["Mjölk"] } },
        meals: { "2026-12-10": "Tacos" },
        countdowns: [{ id: "sportlov", title: "Sportlov", date: "2027-03-01" }],
        layouts: {
          portrait: widgets(
            {
              type: "birthdays",
              age: false,
              birthdays: [
                { name: "alva", date: "2018-01-14" },
                { name: "Farmor", date: "1951-03-30" },
              ],
            },
            { type: "countdown", title: "Julafton", date: "2026-12-24" },
          ),
          landscape: {
            orientation: "landscape",
            ...widgets(
              { type: "birthdays", birthdays: [{ name: "Farmor", date: "1951-03-30" }] },
              { type: "countdown", date: "2026-12-31" },
              { type: "countdown" },
            ),
          },
        },
      },
    ],
    ["store:device:telemetry", json({ receivedAt: "2026-12-09T05:00:00Z", orientation: 1 })],
    ["store:frame:bmp", { value: new Uint8Array([1]), metadata: { etag: '"a"' } }],
    [
      "store:background:index",
      json([
        { id: "a", orientation: "portrait", edit: { zoom: 1 } },
        { id: "b", orientation: "landscape", edit: { zoom: 2 } },
      ]),
    ],
    ["store:background:a:source", { value: new Uint8Array([0xff, 0xd8]) }],
    ["store:background:b:source", { value: new Uint8Array([0xff, 0xd8]) }],
  ]);
const run = async (from: Map<string, unknown>, vars: Record<string, unknown> = env) => {
  const writes = new Map(await migration({ get: <T>(key: string) => from.get(key) as T | undefined }, vars));
  return { writes, state: writes.get(STATE) as BoardState };
};

afterEach(() => vi.restoreAllMocks());

describe("migration", () => {
  it("makes content of the settings", async () => {
    const { state } = await run(old());
    expect(state.settings).toEqual({
      timezone: "Europe/Stockholm",
      locale: "sv-SE",
      place: { lat: 59.9139, lon: 10.7522, name: "Oslo" },
      calendarDays: 9,
      people: [
        { name: "Alva", color: "red", birthday: "2018-01-14" },
        { name: "Noah", color: "red" },
        { name: "Farmor", birthday: "1951-03-30" },
      ],
      calendars: [
        { id: "c1", name: "Familj", color: "black", url: "https://fixture.invalid/family.ics" },
        { id: "c2", name: "Calendar 2", color: "black", url: "https://fixture.invalid/other.ics" },
      ],
      sources: { weather: { contact: "my-frame/1.0 me@example.com" }, electricity: { area: "SE3" } },
    });
    expect(state).toMatchObject({
      rev: 8,
      notes: [{ id: "n1" }],
      lists: { shopping: { items: ["Mjölk"] } },
      meals: { "2026-12-10": "Tacos" },
    });
  });

  it("gives the frame its name, settings and layouts, which are still valid", async () => {
    const { state, writes } = await run(old());
    expect(Object.keys(state.frames)).toEqual(["frame"]);
    const { shows, ...own } = state.frames.frame;
    const { layouts } = state;
    // Each has become a layout of its own, called after the frame, and is what it shows.
    expect(shows).toEqual({ portrait: { always: "frame-portrait", times: [] }, landscape: { always: "frame-landscape", times: [] } });
    expect(Object.values(layouts).map((l) => parseLayout(l).layout?.name)).toEqual(["frame", "frame"]);
    expect(misplaced(layouts, state.frames.frame)).toBeUndefined();
    expect(own).toEqual({ model: "L", wakeTimes: ["06:00", "12:00", "17:30"], lowBatteryMv: 4400, autoRotation: false });
    for (const layout of Object.values(layouts)) expect(parseLayout(layout).problems).toEqual([]);
    expect(state.countdowns.map((c) => c.title)).toEqual(["Julafton", "torsdag 31 december", "Sportlov"]);
    const occasions = Object.values(layouts).flatMap((l) => parseLayout(l).layout!.rows[0].widgets.filter((w) => w.type === "countdown"));
    expect(occasions.map((w) => w.occasion)).toEqual(["julafton", "torsdag-31-december", undefined]);
    expect(writes.get("store:frame:frame:telemetry")).toBeDefined();
    expect(writes.get("store:frame:frame:image")).toMatchObject({ metadata: { etag: '"a"' } });
    // It goes on working from there.
    expect(applyOp(state, { op: "add_note", text: "Ny" }, "2026-12-09").state.notes).toHaveLength(2);
  });

  it("keeps one photo for all the backgrounds that were made from it", async () => {
    const { writes } = await run(old());
    const list = (key: string) => JSON.parse((writes.get(key) as { value: string }).value);
    const [photo] = list("store:photo:index");
    expect(list("store:photo:index")).toHaveLength(1);
    expect(list("store:background:made")).toEqual([
      { id: "a", photo, board: "portrait", edit: { zoom: 1 } },
      { id: "b", photo, board: "landscape", edit: { zoom: 2 } },
    ]);
  });

  it("tells one of each model apart, as they do when they call", async () => {
    const from = old();
    from.set("store:device:telemetry:7", json({ receivedAt: "2026-12-09T05:00:00Z", display: "epd7" }));
    const { state } = await run(from);
    expect(Object.entries(state.frames).map(([name, f]) => [name, f.model])).toEqual([
      ["frame", "L"],
      ["frame-7", "7"],
    ]);
  });

  it("only adds: what was there is left for the version before, and it is done once", async () => {
    const from = old();
    const { writes } = await run(from);
    for (const key of writes.keys()) expect(from.has(key), key).toBe(false);
    expect((await run(new Map([...from, ...writes]))).writes.size).toBe(0);
  });

  it("gives layouts that belonged to frames a name and a place of their own", async () => {
    const layout = (more = {}) => ({ name: "Family", ...widgets({ type: "people" }), ...more });
    const kitchen = { label: "Köket", model: "L", wakeTimes: ["07:00"], lowBatteryMv: 4400 };
    const before = {
      ...emptyState(),
      rev: 3,
      frames: {
        kitchen: { ...kitchen, layouts: { portrait: layout(), landscape: layout({ orientation: "landscape" }) } },
        hall: { ...kitchen, label: "Hallen", layouts: { portrait: layout() } },
        office: { ...kitchen, label: undefined, layouts: {} },
      },
    };
    const from = new Map<string, unknown>([["board", before]]);
    const { state, writes } = await run(from);
    expect([...writes.keys()]).toEqual([STATE]);
    expect(state.rev).toBe(3);
    expect(state.frames.kitchen).toEqual({
      ...kitchen,
      shows: { portrait: { always: "kitchen-portrait", times: [] }, landscape: { always: "kitchen-landscape", times: [] } },
    });
    expect(state.frames.office.shows).toEqual({});
    expect(state.layouts).toEqual({
      "kitchen-portrait": layout({ name: "Köket" }),
      "kitchen-landscape": layout({ name: "Köket", orientation: "landscape" }),
      "hall-portrait": layout({ name: "Hallen" }),
    });
    for (const frame of Object.values(state.frames)) expect(misplaced(state.layouts, frame)).toBeUndefined();
    expect((await run(new Map([...from, ...writes]))).writes.size).toBe(0);
  });

  it("has nothing to do for someone who starts now", async () => {
    expect((await run(new Map(), { FRAME_PASSWORD: "s3cret-enough", FRAME: {} })).writes.size).toBe(0);
  });

  it("leaves out what is not valid, and does not say what it was", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { state } = await run(new Map(), {
      ...env,
      TIMEZONE: "Mars/SECRET",
      CALENDARS: "Hemlig|green|ftp://x/SECRET",
      WAKE_TIMES: "SECRET",
    });
    expect(state.settings).toMatchObject({ calendars: [], locale: "sv-SE" });
    expect(state.settings.timezone).toBeUndefined();
    expect(state.frames.frame.wakeTimes).toEqual(["06:00", "12:00", "17:00"]);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRET/);
  });
});
