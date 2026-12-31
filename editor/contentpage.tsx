import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { nextTimes } from "../src/repeat";
import { DAY_NAMES } from "../src/shows";
import { LIMITS } from "../src/state/limits";
import { weekdayOf } from "../src/time";
import { api, type ContentView, type EditorState, EXPORT, type Place, photoUrl } from "./api";
import { changesTo, type Draft, draftOf, isChanged, moved, newId, type Recurring, repeatOf } from "./content";
import { Chips, Choice, Cross, capital, Field, Option, Plus, Range, TextInput } from "./fields";
import { readPhoto } from "./images";
import { type Said, Top, useGuard } from "./top";
import type { Prop } from "./widgets";

const SECTIONS = {
  people: "People",
  calendars: "Calendars",
  countdowns: "Occasions",
  notes: "Notes",
  recurring: "Recurring notes",
  lists: "Lists",
  meals: "Meals",
  photos: "Photos",
  general: "Place and language",
  file: "Export and import",
};
export type Section = keyof typeof SECTIONS;
export const isSection = (s: string | undefined): s is Section => s !== undefined && Object.hasOwn(SECTIONS, s);

const COLOURS = ["red", "blue", "green", "yellow", "black"] as const;

interface Props {
  state: EditorState;
  section: Section;
  active: boolean;
  nav: ComponentChildren;
  onSection(s: Section): void;
  onDirty(dirty: boolean): void;
  onState(state: EditorState): void;
  /** Everything has been replaced, also what is open. */
  onRestored(state: EditorState, said: Said): void;
  start?: Said;
}

/** What all frames can show. Each part is one short form, and they are saved together. */
export function ContentPage({ state, section, active, nav, onSection, onDirty, onState, onRestored, start: first }: Props) {
  const [opened, setOpened] = useState<ContentView>(state.content);
  const [draft, setDraft] = useState<Draft>(() => draftOf(state.content));
  const [said, setSaid] = useState<Said | undefined>(first);
  const [saving, setSaving] = useState(false);
  const dirty = isChanged(opened, draft);
  useEffect(() => onDirty(dirty), [dirty]);
  useGuard(dirty);

  const start = (content: ContentView) => {
    setOpened(content);
    setDraft(draftOf(content));
  };
  // An agent has written something. It is shown, unless that would take away what is being filled in.
  useEffect(() => {
    if (!dirty) start(state.content);
  }, [state.content]);

  const set = (change: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setSaid(undefined);
  };
  const save = async () => {
    setSaving(true);
    try {
      const changes = changesTo(opened, draft);
      const next = Object.keys(changes.content).length > 0 ? await api.saveContent(changes) : state;
      onState(next);
      start(next.content);
      setSaid({ text: "Saved. Each frame shows it the next time it wakes." });
    } catch (e) {
      setSaid({ text: `Not saved. ${(e as Error).message}`, bad: true });
    } finally {
      setSaving(false);
    }
  };

  const form: Record<Section, () => ComponentChildren> = {
    people: () => <People draft={draft} set={set} />,
    calendars: () => <Calendars draft={draft} set={set} />,
    countdowns: () => <Occasions draft={draft} set={set} />,
    notes: () => <Notes draft={draft} set={set} />,
    recurring: () => <RecurringNotes draft={draft} set={set} />,
    lists: () => <Lists draft={draft} set={set} />,
    meals: () => <Meals draft={draft} set={set} />,
    photos: () => <Photos ids={state.photos} onState={onState} onSaid={setSaid} />,
    general: () => <General draft={draft} set={set} sources={state.sources} />,
    file: () => <Backup onSaid={setSaid} onRestored={onRestored} />,
  };
  return (
    <div class="app page" hidden={!active}>
      <Top nav={nav} said={said ?? { text: dirty ? "Not saved yet." : "Shared by all frames." }}>
        <button
          type="button"
          class="quiet"
          disabled={!dirty || saving}
          onClick={() => {
            start(state.content);
            setSaid(undefined);
          }}
        >
          Undo changes
        </button>
        <button type="button" class="save" disabled={!dirty || saving} onClick={save}>
          {saving ? "Saving…" : "Save content"}
        </button>
      </Top>
      <nav class="shelf" aria-label="Content">
        <ul class="places">
          {(Object.keys(SECTIONS) as Section[]).map((s) => (
            <li key={s}>
              <button type="button" aria-current={s === section ? "page" : undefined} onClick={() => onSection(s)}>
                {SECTIONS[s]}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main class="sheet">
        <div class="form">
          <h2>{SECTIONS[section]}</h2>
          {form[section]()}
        </div>
      </main>
    </div>
  );
}

interface FormProps {
  draft: Draft;
  set(change: Partial<Draft>): void;
}

/** Lines that can be added, changed and removed. */
function Lines<T>({
  list,
  kind,
  max,
  fresh,
  add,
  name,
  sortable,
  onChange,
  children,
}: {
  list: T[];
  /** Which columns it has, for the styles. */
  kind: string;
  max: number;
  fresh(): T;
  add: string;
  name(item: T): string;
  /** The order means something, and can be changed. */
  sortable?: boolean;
  onChange(list: T[]): void;
  children(item: T, change: (c: Partial<T>) => void, label: (what: string) => string): ComponentChildren;
}) {
  const lines = useRef<HTMLUListElement>(null);
  const [held, setHeld] = useState<number>();
  /** So that the arrow keys go on with the line that was moved. */
  const focusGrip = (i: number) => lines.current!.children[i].querySelector<HTMLElement>(".grip")?.focus();
  /** Follow the pointer. The line changes places with those it passes, so it is always shown where it would land. */
  const pull = (e: PointerEvent, from: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    let at = from;
    let now = list;
    setHeld(at);
    focusGrip(at);
    const onMove = (m: PointerEvent) => {
      const middles = [...lines.current!.children].map((li) => {
        const { top, height } = li.getBoundingClientRect();
        return top + height / 2;
      });
      const to = middles.filter((y, i) => i !== at && y < m.clientY).length;
      if (to === at) return;
      now = moved(now, at, to);
      at = to;
      setHeld(at);
      onChange(now);
      focusGrip(at);
    };
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      setHeld(undefined);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };
  const nudge = (e: KeyboardEvent, from: number) => {
    const to = from + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0);
    if (to === from) return;
    e.preventDefault();
    if (to < 0 || to >= list.length) return;
    onChange(moved(list, from, to));
    focusGrip(to);
  };
  return (
    <>
      <ul class={`lines ${kind}`} ref={lines}>
        {list.map((item, i) => (
          <li key={i} class={held === i ? "held" : undefined}>
            {children(
              item,
              (c) => onChange(list.map((x, j) => (j === i ? { ...x, ...c } : x))),
              (what) => `${what}, ${name(item) || `line ${i + 1}`}`,
            )}
            {sortable && list.length > 1 ? (
              <button
                type="button"
                class="grip"
                title="Pull to change the order"
                aria-label={`Move ${name(item) || `line ${i + 1}`}. Pull it, or use the up and down arrows.`}
                onPointerDown={(e) => pull(e, i)}
                onKeyDown={(e) => nudge(e, i)}
              >
                <svg viewBox="0 0 10 16" aria-hidden="true">
                  {[2, 8, 14].flatMap((y) => [2, 8].map((x) => <circle key={`${x}.${y}`} cx={x} cy={y} r="1.5" />))}
                </svg>
              </button>
            ) : null}
            <button
              type="button"
              class="drop"
              aria-label={`Remove ${name(item) || `line ${i + 1}`}`}
              onClick={() => onChange(list.filter((_, j) => j !== i))}
            >
              <Cross />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="more" disabled={list.length >= max} onClick={() => onChange([...list, fresh()])}>
        <Plus />
        {add}
      </button>
    </>
  );
}

function Text(p: { label: string; value: string; max: number; placeholder?: string; onChange(v: string): void }) {
  return <TextInput aria-label={p.label} value={p.value} maxLength={p.max} placeholder={p.placeholder} onText={p.onChange} />;
}
function Day(p: { label: string; value: string; onChange(v: string): void }) {
  return <input type="date" max="9999-12-31" aria-label={p.label} value={p.value} onInput={(e) => p.onChange(e.currentTarget.value)} />;
}
/** A colour of the panel, as a list: there is one on every line. */
function Colour<T extends string>(p: { label: string; value: T | undefined; none?: string; onChange(v: T | undefined): void }) {
  return (
    <span class="colour">
      <i class={p.value ?? "no"} />
      <select
        aria-label={p.label}
        value={p.value ?? ""}
        onChange={(e) => p.onChange((e.currentTarget.value || undefined) as T | undefined)}
      >
        {p.none ? <option value="">{p.none}</option> : null}
        {COLOURS.map((c) => (
          <option key={c} value={c}>
            {capital(c)}
          </option>
        ))}
      </select>
    </span>
  );
}
const Heads = ({ kind, children }: { kind: string; children: string[] }) => (
  <div class={`heads ${kind}`} aria-hidden="true">
    {children.map((c) => (
      <span key={c}>{c}</span>
    ))}
  </div>
);

function People({ draft, set }: FormProps) {
  return (
    <>
      <p class="hint">
        Someone with a colour gets a row of their own among the calendars. What is in a calendar with their name, or has their name in its
        title, goes there. The rows come in this order. Leave the colour out for someone who is only here for their birthday.
      </p>
      {draft.people.length > 0 ? <Heads kind="person">{["Name", "Colour", "Birthday"]}</Heads> : null}
      <Lines
        kind="person"
        sortable
        list={draft.people}
        max={40}
        add="Add a person"
        fresh={(): Draft["people"][number] => ({ name: "", birthday: "" })}
        name={(p) => p.name}
        onChange={(people) => set({ people })}
      >
        {(p, change, label) => (
          <>
            <Text label={label("Name")} value={p.name} max={30} onChange={(name) => change({ name })} />
            <Colour label={label("Colour")} value={p.color} none="None" onChange={(color) => change({ color })} />
            <Day label={label("Birthday")} value={p.birthday} onChange={(birthday) => change({ birthday })} />
          </>
        )}
      </Lines>
    </>
  );
}

function Calendars({ draft, set }: FormProps) {
  return (
    <>
      <p class="hint">
        Paste the calendar's secret address, which ends in .ics. Whoever has that address can read the calendar, so it is stored but never
        shown again.
      </p>
      {draft.calendars.length > 0 ? <Heads kind="calendar">{["Name", "Colour", "Address"]}</Heads> : null}
      <Lines
        kind="calendar"
        sortable
        list={draft.calendars}
        max={20}
        add="Add a calendar"
        fresh={(): Draft["calendars"][number] => ({ id: newId(), name: "", color: "black", url: "" })}
        name={(c) => c.name}
        onChange={(calendars) => set({ calendars })}
      >
        {(c, change, label) => (
          <>
            <Text label={label("Name")} value={c.name} max={40} onChange={(name) => change({ name })} />
            <Colour label={label("Colour")} value={c.color} onChange={(color) => change({ color: color ?? "black" })} />
            {c.host && c.url === undefined ? (
              <span class="kept">
                <span title={c.host}>{c.host}</span>
                <button type="button" aria-label={label("Replace the address")} onClick={() => change({ url: "" })}>
                  Replace
                </button>
              </span>
            ) : (
              <span class="kept">
                <TextInput
                  autocomplete="off"
                  spellcheck={false}
                  aria-label={label("Address")}
                  value={c.url ?? ""}
                  maxLength={2000}
                  placeholder="https://…"
                  onText={(url) => change({ url })}
                />
                {c.host ? (
                  <button type="button" aria-label={label("Keep the old address")} onClick={() => change({ url: undefined })}>
                    Keep the old
                  </button>
                ) : null}
              </span>
            )}
          </>
        )}
      </Lines>
      <Range
        label="Days ahead to fetch"
        value={draft.calendarDays}
        min={2}
        max={31}
        step={1}
        onChange={(calendarDays) => set({ calendarDays })}
      />
    </>
  );
}

function Occasions({ draft, set }: FormProps) {
  return (
    <>
      <p class="hint">Days to count down to. One that has passed goes away by itself. Birthdays are under People.</p>
      {draft.countdowns.length > 0 ? <Heads kind="occasion">{["What", "When"]}</Heads> : null}
      <Lines
        kind="occasion"
        list={draft.countdowns}
        max={LIMITS.countdowns}
        add="Add an occasion"
        fresh={(): Draft["countdowns"][number] => ({ title: "", date: "" })}
        name={(c) => c.title}
        onChange={(countdowns) => set({ countdowns })}
      >
        {(c, change, label) => (
          <>
            <Text label={label("What")} value={c.title} max={LIMITS.title} onChange={(title) => change({ title })} />
            <Day label={label("When")} value={c.date} onChange={(date) => change({ date })} />
          </>
        )}
      </Lines>
    </>
  );
}

function Notes({ draft, set }: FormProps) {
  const people = [...new Set(draft.people.map((p) => p.name.trim()).filter(Boolean))];
  return (
    <>
      <p class="hint">A note for one person goes in their row. Without a last day it stays until you remove it.</p>
      {draft.notes.length > 0 ? <Heads kind="memo">{["Note", "For", "Last day"]}</Heads> : null}
      <Lines
        kind="memo"
        sortable
        list={draft.notes}
        max={LIMITS.notes - draft.recurring.length}
        add="Add a note"
        fresh={(): Draft["notes"][number] => ({ text: "", person: "", until: "" })}
        name={(n) => n.text}
        onChange={(notes) => set({ notes })}
      >
        {(n, change, label) => (
          <>
            <Text label={label("Note")} value={n.text} max={LIMITS.noteText} onChange={(text) => change({ text })} />
            <select aria-label={label("For")} value={n.person} onChange={(e) => change({ person: e.currentTarget.value })}>
              <option value="">Everyone</option>
              {[...people, ...(n.person && !people.includes(n.person) ? [n.person] : [])].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <Day label={label("Last day")} value={n.until} onChange={(until) => change({ until })} />
          </>
        )}
      </Lines>
    </>
  );
}

const UNITS = { day: ["day", "days"], week: ["week", "weeks"], month: ["month", "months"] } as const;
const shortDay = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function RecurringNotes({ draft, set }: FormProps) {
  const people = [...new Set(draft.people.filter((p) => p.color).map((p) => p.name.trim()))].filter(Boolean);
  const today = days(draft.timezone, 1)[0];
  const coming = (n: Recurring) => {
    const repeat = repeatOf(n);
    const times = repeat ? nextTimes(repeat, today, 3).filter((t) => !n.until || t.date <= n.until) : [];
    return times.map((t) => `${shortDay.format(Date.parse(t.date))}${n.who.length > 1 ? ` ${n.who[t.n % n.who.length]}` : ""}`).join(", ");
  };
  return (
    <>
      <p class="hint">
        For what comes back and needs no calendar: the bins, the gym bag, whose turn it is. It is shown on the day, and the day before under
        tomorrow.
      </p>
      <Lines
        kind="recurring"
        list={draft.recurring}
        max={LIMITS.notes - draft.notes.length}
        add="Add a recurring note"
        fresh={(): Recurring => ({ text: "", who: [], every: 1, unit: "week", days: [weekdayOf(today)], from: today, until: "" })}
        name={(n) => n.text}
        onChange={(recurring) => set({ recurring })}
      >
        {(n, change, label) => (
          <>
            <Text
              label={label("Note")}
              value={n.text}
              max={LIMITS.noteText}
              placeholder="Put the bins out"
              onChange={(text) => change({ text })}
            />
            <div class="rule">
              <span>Every</span>
              <select aria-label={label("How many")} value={n.every} onChange={(e) => change({ every: Number(e.currentTarget.value) })}>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
              <select
                aria-label={label("Days, weeks or months")}
                value={n.unit}
                onChange={(e) => change({ unit: e.currentTarget.value as Recurring["unit"] })}
              >
                {(Object.keys(UNITS) as Recurring["unit"][]).map((u) => (
                  <option key={u} value={u}>
                    {UNITS[u][n.every === 1 ? 0 : 1]}
                  </option>
                ))}
              </select>
              <span>from</span>
              <Day label={label("First day")} value={n.from} onChange={(from) => change({ from })} />
              <span>until</span>
              <Day label={label("Last day")} value={n.until} onChange={(until) => change({ until })} />
            </div>
            {n.unit === "week" ? (
              <Chips
                label="On"
                options={DAY_NAMES.map((name, i) => ({ value: i + 1, name }))}
                value={n.days}
                onChange={(d) => change({ days: d })}
              />
            ) : null}
            {people.length > 0 || n.who.length > 0 ? (
              <Chips
                label="For"
                counted
                options={[...people, ...n.who.filter((w) => !people.includes(w))].map((name) => ({ value: name, name }))}
                value={n.who}
                onChange={(who) => change({ who })}
              />
            ) : null}
            <p class="help">
              {n.who.length === 0 ? "For everyone. " : n.who.length > 1 ? "They take turns, in the order you chose them. " : ""}
              {coming(n) ? `Next: ${coming(n)}.` : "Does not come back after this."}
            </p>
          </>
        )}
      </Lines>
    </>
  );
}

function Lists({ draft, set }: FormProps) {
  return (
    <>
      <p class="hint">One thing on each line.</p>
      <Lines
        kind="list"
        list={draft.lists}
        max={LIMITS.lists}
        add="Add a list"
        fresh={(): Draft["lists"][number] => ({ title: "", items: "" })}
        name={(l) => l.title || capital(l.key ?? "")}
        onChange={(lists) => set({ lists })}
      >
        {(l, change, label) => (
          <>
            <Text
              label={label("Name of the list")}
              value={l.title}
              max={LIMITS.title}
              placeholder={l.key ? capital(l.key) : "Name of the list"}
              onChange={(title) => change({ title })}
            />
            <textarea
              aria-label={label("What is on it")}
              rows={Math.min(14, Math.max(4, l.items.split("\n").length + 1))}
              value={l.items}
              onInput={(e) => change({ items: e.currentTarget.value })}
            />
          </>
        )}
      </Lines>
    </>
  );
}

const DAY = 86_400_000;
/** The days to come, where the frames are. */
function days(timezone: string, count: number): string[] {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone || undefined }).format(new Date());
  return Array.from({ length: count }, (_, i) => new Date(Date.parse(today) + i * DAY).toISOString().slice(0, 10));
}
const dayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function Meals({ draft, set }: FormProps) {
  return (
    <>
      <p class="hint">What there is for dinner, two weeks ahead.</p>
      {days(draft.timezone, 14).map((date) => (
        <div class="meal" key={date}>
          <label for={date}>{dayName.format(Date.parse(date))}</label>
          <TextInput
            id={date}
            maxLength={LIMITS.mealText}
            value={draft.meals[date] ?? ""}
            onText={(text) => {
              const { [date]: _, ...others } = draft.meals;
              set({ meals: Object.fromEntries(Object.entries(text ? { ...others, [date]: text } : others).sort()) });
            }}
          />
        </div>
      ))}
    </>
  );
}

/** Photos are kept and removed at once: they are not part of what is saved together. */
function Photos({ ids, onState, onSaid }: { ids: string[]; onState(s: EditorState): void; onSaid(s: Said | undefined): void }) {
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<EditorState>, done: string) => {
    setBusy(true);
    setAsking(undefined);
    try {
      onState(await what());
      onSaid({ text: done });
    } catch (e) {
      onSaid({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const add = (files: File[]) =>
    act(
      async () => {
        for (const file of files) await api.addPhoto((await readPhoto(file)).source);
        return api.state();
      },
      files.length === 1 ? "The photo has been added." : "The photos have been added.",
    );
  return (
    <>
      <p class="hint">Can be the background of any frame. How it is cropped and toned is set in each layout.</p>
      <label class="file small">
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            if (files.length > 0) add(files);
            e.currentTarget.value = "";
          }}
        />
        <span>
          {busy ? null : <Plus />}
          {busy ? "One moment…" : "Add photos"}
        </span>
      </label>
      <ul class="library">
        {ids.map((id, i) => (
          <li key={id}>
            <img src={photoUrl(id)} alt={`${i + 1} of ${ids.length}`} loading="lazy" />
            {asking === id ? (
              <span class="buttons">
                <button type="button" class="sure" onClick={() => act(() => api.removePhoto(id), "The photo has been removed.")}>
                  Remove for good
                </button>
                <button type="button" onClick={() => setAsking(undefined)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" class="link" disabled={busy} aria-label={`Remove photo ${i + 1}`} onClick={() => setAsking(id)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The languages the board can be written in, with how each writes dates. */
const LOCALES = ["en-GB", "en-US", "sv-SE", "nb-NO", "de-DE"];
const language = new Intl.DisplayNames("en", { type: "language" });
const nameOfLocale = (locale: string) => {
  try {
    return language.of(locale) ?? locale;
  } catch {
    return locale;
  }
};
const ZONES = Intl.supportedValuesOf("timeZone");

/** The name of the place, and a search for where that is. */
function PlaceName({ name, onName, onFound }: { name: string; onName(name: string): void; onFound(p: Place): void }) {
  const [found, setFound] = useState<Place[]>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const forget = () => {
    setFound(undefined);
    setProblem(undefined);
  };
  const find = async (e: Event) => {
    e.preventDefault();
    forget();
    setBusy(true);
    try {
      const places = await api.findPlaces(name);
      setFound(places);
      if (places.length === 0) setProblem("Found no such place. Try a larger one nearby, or fill in the numbers yourself.");
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="find" onSubmit={find}>
      <Field label="Name" help="Shown on the board. Can be left out.">
        {(id) => (
          <div class="beside">
            <TextInput
              id={id}
              value={name}
              maxLength={40}
              onText={(text) => {
                forget();
                onName(text);
              }}
            />
            <button type="submit" class="more" disabled={busy || name.trim().length < 2}>
              {busy ? "Finding…" : "Find"}
            </button>
          </div>
        )}
      </Field>
      <div role="status">
        {problem ? <p class="help">{problem}</p> : null}
        {found && found.length > 0 ? (
          <>
            <ul class="found">
              {found.map((p) => (
                <li key={`${p.lat},${p.lon}`}>
                  <button
                    type="button"
                    onClick={() => {
                      forget();
                      onFound(p);
                    }}
                  >
                    {p.name}
                    <small>{p.within}</small>
                  </button>
                </li>
              ))}
            </ul>
            <p class="help">
              From{" "}
              <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
                Open-Meteo
              </a>{" "}
              and{" "}
              <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
                GeoNames
              </a>
              .
            </p>
          </>
        ) : null}
      </div>
    </form>
  );
}

function General({ draft, set, sources }: FormProps & { sources: EditorState["sources"] }) {
  const { place, timezone, locale } = draft;
  const at = (change: Partial<Draft["place"]>) => set({ place: { ...place, ...change } });
  const input = (key: keyof Draft["place"], max: number, placeholder?: string) => (id: string) => (
    <TextInput id={id} value={place[key]} maxLength={max} placeholder={placeholder} onText={(text) => at({ [key]: text })} />
  );
  return (
    <>
      <Field label="Language" help="Of what is written on the frames, dates too.">
        {(id) => (
          <select id={id} value={locale} onChange={(e) => set({ locale: e.currentTarget.value })}>
            {[...LOCALES, ...(LOCALES.includes(locale) ? [] : [locale])].map((l) => (
              <option key={l} value={l}>
                {nameOfLocale(l)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Time zone">
        {(id) => (
          <select id={id} value={timezone} onChange={(e) => set({ timezone: e.currentTarget.value })}>
            {timezone ? null : <option value="">Choose one</option>}
            {[...(timezone && !ZONES.includes(timezone) ? [timezone] : []), ...ZONES].map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        )}
      </Field>

      <h3>Place</h3>
      <p class="hint">
        For the weather and the sun. "Find" looks up the numbers for a town or village, and its time zone. For an exact spot, right-click it
        on a map to see them.
      </p>
      <PlaceName
        name={place.name}
        onName={(name) => at({ name })}
        onFound={(p) =>
          set({ place: { name: p.name.slice(0, 40), lat: String(p.lat), lon: String(p.lon) }, timezone: p.timezone ?? timezone })
        }
      />
      <div class="pair">
        <Field label="Latitude">{input("lat", 12, "59.33")}</Field>
        <Field label="Longitude">{input("lon", 12, "18.07")}</Field>
      </div>

      {sources.map(({ id, title, schema }) => (
        <section key={id}>
          <h3>{title}</h3>
          {Object.entries((schema as { properties: Record<string, Prop> }).properties).map(([key, prop]) => {
            const { [key]: value, ...others } = draft.sources[id] ?? {};
            const change = (v: unknown) => set({ sources: { ...draft.sources, [id]: v ? { ...others, [key]: String(v) } : others } });
            return prop.enum ? (
              <Choice key={key} label={prop.title ?? capital(key)} options={prop.enum} value={value} onChange={change} />
            ) : (
              <Option key={key} name={key} prop={prop} value={value} onChange={change} />
            );
          })}
        </section>
      ))}
    </>
  );
}

interface Kept {
  name: string;
  content: unknown;
  /** What is in it, in words. */
  holds: string;
}

/** All of it as a file: to keep, or to take to another deployment. */
function Backup({ onSaid, onRestored }: { onSaid(s: Said | undefined): void; onRestored: Props["onRestored"] }) {
  const [kept, setKept] = useState<Kept>();
  const [busy, setBusy] = useState(false);
  const read = async (file: File) => {
    onSaid(undefined);
    setKept(undefined);
    try {
      const content = JSON.parse(await file.text());
      const count = (list: object, one: string, many: string) => {
        const n = Object.keys(list).length;
        return `${n} ${n === 1 ? one : many}`;
      };
      const { settings, frames, lists } = content;
      const holds = [
        count(settings.people, "person", "people"),
        count(settings.calendars, "calendar", "calendars"),
        count(lists, "list", "lists"),
        count(frames, "frame", "frames"),
      ];
      setKept({ name: file.name, content, holds: `${holds.slice(0, -1).join(", ")} and ${holds.at(-1)}` });
    } catch {
      onSaid({ text: "This is not a file that was exported here.", bad: true });
    }
  };
  const restore = async ({ content }: Kept) => {
    setBusy(true);
    try {
      const { state, lost } = await api.restore(content);
      onRestored(state, { text: lost > 0 ? "Imported. Some photos are not here, so choose those again." : "Imported." });
    } catch (e) {
      onSaid({ text: `Nothing has been changed. ${(e as Error).message}`, bad: true });
      setBusy(false);
    }
  };
  return (
    <>
      <p class="hint">
        Everything that is saved, in one file: the content, the layouts and the frames. Photos and passwords are not in it.
      </p>
      <p class="hint">
        The calendars' secret addresses are in it. Whoever has the file can read the calendars, so keep it like a password.
      </p>
      <a class="more" href={EXPORT} download>
        Export
      </a>

      <h3>Import</h3>
      <p class="hint">What is in the file takes the place of what is here. Layouts and frames that are not in the file stay as they are.</p>
      {kept ? (
        <>
          <p class="hint">
            <b>{kept.name}</b> has {kept.holds}.
          </p>
          <div class="buttons">
            <button type="button" class="sure" disabled={busy} onClick={() => restore(kept)}>
              {busy ? "Importing…" : "Replace what is here"}
            </button>
            <button type="button" disabled={busy} onClick={() => setKept(undefined)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <label class="file small">
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) read(file);
              e.currentTarget.value = "";
            }}
          />
          Choose a file
        </label>
      )}
    </>
  );
}
