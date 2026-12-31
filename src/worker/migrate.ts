import { type Calendar, Calendar as CalendarSchema, emptySettings, Person, Place, Settings } from "../content";
import type { FrameModel } from "../device/spec";
import { FrameOptions, frameName, newFrame } from "../frames";
import { sha256 } from "../hash";
import { liftLayouts } from "../state/lift";
import { type BoardState, type Countdown, emptyState, LIMITS, slug } from "../state/state";

/**
 * Settings used to be secrets of the Worker, and birthdays, occasions and
 * photos parts of a layout. This copies them, once, to where they are now:
 * content that all frames share, and frames by name. After that, every frame had
 * layouts of its own, and those are given a name and a place of their own. It
 * writes to new keys and leaves the old ones, so the version before still works
 * if it is put back.
 * To be deleted once every deployment has been through it.
 */

interface Kv {
  get<T>(key: string): T | undefined;
}
interface Entry {
  value: string | Uint8Array;
  metadata?: unknown;
}
type Raw = Readonly<Record<string, unknown>>;

/** Where the state is kept. */
export const STATE = "content";
/** Where it was while layouts belonged to frames. */
const BEFORE = "board";
/** The state as it was then. */
type Before = Omit<BoardState, "layouts" | "frames"> & { frames: Record<string, object> };
const lift = (state: Before): BoardState => ({ ...state, ...liftLayouts(state.frames) }) as BoardState;

/** What to write, or nothing when it has been done, or when there is nothing to copy. */
export async function migration(kv: Kv, env: Raw): Promise<[string, unknown][]> {
  if (kv.get(STATE) !== undefined) return [];
  const before = kv.get<Before>(BEFORE);
  if (before) return [[STATE, lift(before)]];
  const text = (key: string) => (typeof env[key] === "string" ? (env[key] as string).trim() : "");
  const old = kv.get<Partial<BoardState> & { layouts?: Record<string, unknown> }>("state");
  const writes: [string, unknown][] = [];

  const settings = settingsFrom(text);
  const countdowns = [...(old?.countdowns ?? [])];
  const layouts = structuredClone(old?.layouts ?? {});
  for (const layout of Object.values(layouts)) moveData(layout, settings, countdowns);

  // One of each model could be in use, under the same user name.
  const user = frameName(text("FRAME_USER"));
  const models = (["L", "7"] as const).filter(
    (m) => kv.get(oldKey("device:telemetry", m)) || Object.keys(layouts).some((k) => k.startsWith("7-") === (m === "7")),
  );
  const frames: Before["frames"] = {};
  for (const model of models) {
    const name = models.length > 1 && model === "7" ? `${user}-7` : user;
    frames[name] = { ...newFrame(model), ...optionsFrom(text), layouts: layoutsOf(layouts, model) };
    for (const [from, to] of [
      ["frame:bmp", "image"],
      ["frame:status", "status"],
      ["device:telemetry", "telemetry"],
      ["device:settings", "settings"],
    ]) {
      const entry = kv.get<Entry>(oldKey(from, model));
      if (entry) writes.push([`store:frame:${name}:${to}`, entry]);
    }
  }
  // Wake times and the like, for a frame that has not called yet.
  if (models.length === 0 && FRAME_KEYS.some(text)) frames[user] = { ...newFrame("L"), ...optionsFrom(text) };

  const index = kv.get<Entry>("store:background:index");
  if (index) {
    const made = JSON.parse(String(index.value)) as { id: string; orientation: string; edit: unknown }[];
    const photos: string[] = [];
    const backgrounds: object[] = [];
    for (const { id, orientation, edit } of made) {
      const source = kv.get<Entry>(`store:background:${id}:source`);
      if (!(source?.value instanceof Uint8Array)) continue;
      const photo = await sha256(source.value);
      if (!photos.includes(photo)) {
        photos.push(photo);
        writes.push([`store:photo:${photo}`, source]);
      }
      backgrounds.push({ id, photo, board: orientation, edit });
    }
    writes.push(["store:photo:index", { value: JSON.stringify(photos) }]);
    writes.push(["store:background:made", { value: JSON.stringify(backgrounds) }]);
  }

  if (!old && writes.length === 0 && Object.keys(frames).length === 0 && same(settings, emptySettings())) return [];
  const { notes = [], lists = {}, meals = {}, rev = 0 } = old ?? {};
  const state = lift({ ...emptyState(), rev: rev + 1, settings, notes, lists, meals, countdowns, frames });
  return [...writes, [STATE, state]];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const oldKey = (key: string, model: FrameModel) => `store:${key}${model === "L" ? "" : `:${model}`}`;
const FRAME_KEYS = ["WAKE_TIMES", "LOW_BATTERY_MV", "MOTION_WAKEUP", "AUTO_ROTATION", "FRAME_NEW_URL"];

const entries = (v: string) =>
  v
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Says what could not be copied, by name only: some of it is secret. */
const left = (what: string) => console.warn(`[migrate] ${what} was not valid and has been left out`);

function settingsFrom(text: (key: string) => string): Settings {
  const settings = emptySettings();
  const take = <K extends keyof Settings>(from: string, key: K, value: unknown) => {
    if (!text(from)) return;
    const r = Settings.shape[key].safeParse(value);
    if (r.success) settings[key] = r.data as Settings[K];
    else left(from);
  };
  take("TIMEZONE", "timezone", text("TIMEZONE"));
  take("LOCALE", "locale", text("LOCALE"));
  take("CALENDAR_DAYS", "calendarDays", Math.min(31, Math.max(2, Math.round(Number(text("CALENDAR_DAYS"))))));
  if (text("LATITUDE") && text("LONGITUDE")) {
    const place = Place.safeParse({
      lat: Number(text("LATITUDE")),
      lon: Number(text("LONGITUDE")),
      ...(text("LOCATION_NAME") ? { name: text("LOCATION_NAME").slice(0, 40) } : {}),
    });
    if (place.success) settings.place = place.data;
    else left("LATITUDE and LONGITUDE");
  }

  const colours = ["blue", "red", "green", "yellow", "black"];
  for (const [i, entry] of entries(text("PEOPLE")).entries()) {
    const [name, colour] = entry.split("|").map((s) => s.trim());
    const given = colour || colours[i % colours.length];
    const person = Person.safeParse({ name, color: colours.includes(given) ? given : "black" });
    if (person.success && !find(settings, name)) settings.people.push(person.data);
    else left(`entry ${i + 1} of PEOPLE`);
  }
  for (const [i, entry] of entries(text("CALENDARS")).entries()) {
    const parts = entry.split("|").map((s) => s.trim());
    const colour = parts.length >= 3 ? parts[1] : "black";
    const calendar = CalendarSchema.safeParse({
      id: `c${i + 1}`,
      name: parts.length >= 2 ? parts[0].slice(0, 40) : `Calendar ${i + 1}`,
      color: colours.includes(colour) ? colour : "black",
      url: parts.at(-1),
    });
    if (calendar.success) settings.calendars.push(calendar.data satisfies Calendar);
    else left(`entry ${i + 1} of CALENDARS`);
  }
  if (text("MET_USER_AGENT")) settings.sources.weather = { contact: text("MET_USER_AGENT") };
  if (text("ELECTRICITY_AREA")) settings.sources.electricity = { area: text("ELECTRICITY_AREA").toUpperCase() };
  return settings;
}

const find = (settings: Settings, name: string) =>
  settings.people.find((p) => p.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());

function optionsFrom(text: (key: string) => string): Partial<FrameOptions> {
  const flag = (key: string) => (text(key) ? text(key).toLowerCase() === "true" : undefined);
  const given = {
    wakeTimes: text("WAKE_TIMES")
      ? text("WAKE_TIMES")
          .split(",")
          .map((s) => s.trim().padStart(5, "0"))
      : undefined,
    lowBatteryMv: text("LOW_BATTERY_MV") ? Math.round(Number(text("LOW_BATTERY_MV"))) : undefined,
    motionWakeup: flag("MOTION_WAKEUP"),
    autoRotation: flag("AUTO_ROTATION"),
    downloadUrl: text("FRAME_NEW_URL") || undefined,
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(given)) {
    if (value === undefined) continue;
    const r = FrameOptions.shape[key as keyof typeof given].safeParse(value);
    if (r.success) out[key] = r.data;
    else left(key);
  }
  return out;
}

function layoutsOf(layouts: Record<string, unknown>, model: FrameModel): Record<string, unknown> {
  const prefix = model === "L" ? "" : "7-";
  return Object.fromEntries(["portrait", "landscape"].flatMap((way) => (layouts[prefix + way] ? [[way, layouts[prefix + way]]] : [])));
}

/** Take birthdays and occasions out of a layout's widgets and put them with the content. */
function moveData(layout: unknown, settings: Settings, countdowns: Countdown[]): void {
  const rows = (layout as { rows?: { widgets?: Record<string, unknown>[] }[] }).rows ?? [];
  for (const widget of rows.flatMap((r) => r.widgets ?? [])) {
    if (widget.type === "birthdays") {
      for (const { name, date } of (widget.birthdays ?? []) as { name: string; date: string }[]) {
        const known = find(settings, name);
        const person = Person.safeParse({ ...known, name: known?.name ?? name, birthday: known?.birthday ?? date });
        if (!person.success) left("a birthday");
        else if (known) Object.assign(known, person.data);
        else settings.people.push(person.data);
      }
      delete widget.birthdays;
    }
    if (widget.type === "countdown") {
      const { date } = widget;
      if (typeof date === "string") {
        const title = String(widget.title ?? "").trim() || writtenOut(date, settings.locale);
        const there = countdowns.find((c) => c.title === title && c.date === date);
        let id = there?.id ?? slug(title);
        for (let n = 2; !there && countdowns.some((c) => c.id === id); n++) id = `${slug(title)}-${n}`;
        if (!there && countdowns.length < LIMITS.countdowns) countdowns.push({ id, title, date });
        widget.occasion = id;
      }
      delete widget.date;
      delete widget.title;
    }
  }
  countdowns.sort((a, b) => a.date.localeCompare(b.date));
}

const writtenOut = (date: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(date));
