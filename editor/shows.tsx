import { useState } from "preact/hooks";
import { BOARDS, type Board, boardKey, orientationOf, PANELS, WAYS, type Way } from "../src/device/spec";
import { clash, DAY_NAMES, type Hours, MAX_TIMES, sameAs, showsOf, timeSaid, WEEKDAYS, WEEKEND, wholeDay } from "../src/shows";
import type { Plan, Shows, Time } from "../src/shows-schema";
import type { EditorState, FrameView } from "./api";
import { Chips, Cross, Plus } from "./fields";
import { hashOf } from "./place";
import { listed, t, tell } from "./words";

const WAY_NAMES = {
  portrait: "Upright",
  "portrait-over": "Upside down",
  landscape: "On its side",
  "landscape-over": "On its other side",
} as const satisfies Record<Way, string>;
export const wayName = (way: Way): string => t(WAY_NAMES[way]);
/** In the middle of a sentence. */
const wayWords = (way: Way): string => wayName(way).toLocaleLowerCase();

type Library = EditorState["layouts"];
export const layoutName = (l: Library[number]): string => l.layout.name ?? l.id;
/** "OpenPaper L, upright" */
export const boardName = ({ frame, orientation }: Board): string => `${PANELS[frame].name}, ${wayWords(orientation)}`;
/** The boards there are layouts for that can be seen: of the frames there are, and of layouts made for others. */
export const boardsOf = ({ frames, layouts }: Pick<EditorState, "frames" | "layouts">): Board[] =>
  BOARDS.filter((b) => frames.some((f) => f.model === b.frame) || layouts.some((l) => !l.standard && l.layout.frame === b.frame));

/** Where a layout is shown, and when. */
export interface Use {
  frame: FrameView;
  when: string;
  /** The frame has called, and this is what is for now. */
  now: boolean;
}
export function usesOf(frames: FrameView[], id: string): Use[] {
  return frames.flatMap((frame) => {
    const whens = WAYS.filter((way) => sameAs(way, frame.shows) === way).flatMap((way) => {
      const { always, times } = showsOf(frame, way);
      const on = times.filter((t) => t.layout === id).map((time) => tell(timeSaid(time)));
      // How it stands goes without saying when it stands so now.
      const stands = sameAs(frame.stands, frame.shows) === way ? "" : `${wayWords(way)}, `;
      return [...(always === id ? [times.length > 0 ? t("the rest of the time") : t("all the time")] : []), ...on].map((w) => stands + w);
    });
    return whens.length > 0 ? [{ frame, when: whens.join("; "), now: frame.lastCall !== undefined && frame.now === id }] : [];
  });
}

/** What becomes of a layout when it has been saved. */
export function whenShown(frames: FrameView[], id: string): string {
  const uses = usesOf(frames, id);
  const now = uses.filter((u) => u.now);
  if (now.length === 1) {
    const { label, nextWake } = now[0].frame;
    return t("{frame} shows this. It wakes next at {time}.", { frame: label, time: nextWake });
  }
  if (now.length > 1) return t("{frames} show this. Each gets it when it wakes.", { frames: listed(now.map((u) => u.frame.label)) });
  if (uses.length > 0) return t("Not shown right now. {where}.", { where: uses.map((u) => `${u.frame.label}: ${u.when}`).join(". ") });
  return t("No frame shows this yet.");
}

interface Props {
  frame: FrameView;
  plan: Plan;
  layouts: Library;
  onPlan(plan: Plan): void;
}

/** Which layouts a frame shows, and when, for each way it can stand. */
export function PlanForm({ frame, plan, layouts, onPlan }: Props) {
  const set = (way: Way, shows: Shows | undefined) => {
    const { [way]: _, ...others } = plan;
    onPlan(shows ? { ...others, [way]: shows } : others);
  };
  return (
    <>
      {WAYS.map((way) => {
        const right = orientationOf(way);
        const own = right === way || plan[way] !== undefined;
        const shows = showsOf({ model: frame.model, shows: plan }, way);
        return (
          <section class="way" key={way}>
            <h4>
              {wayName(way)}
              {frame.lastCall && frame.stands === way ? <small>{t("It stands like this now")}</small> : null}
            </h4>
            {right === way ? null : (
              <label class="switch">
                <input type="checkbox" checked={!own} onChange={(e) => set(way, e.currentTarget.checked ? undefined : shows)} />
                <span>{t("The same as {way}", { way: wayWords(right) })}</span>
              </label>
            )}
            {own ? (
              <WayForm
                shows={shows}
                fitting={layouts.filter((l) => boardKey(l.layout) === boardKey({ frame: frame.model, orientation: right }))}
                onShows={(s) => set(way, s)}
              />
            ) : null}
          </section>
        );
      })}
    </>
  );
}

/** What a new time starts as: the first of these there is room for. */
const USUAL: Hours[] = [
  { days: WEEKDAYS, from: "05:00", to: "12:00" },
  { days: WEEKEND, from: "05:00", to: "23:00" },
  { days: WEEKDAYS, from: "17:00", to: "23:00" },
];

function WayForm({ shows, fitting, onShows }: { shows: Shows; fitting: Library; onShows(s: Shows): void }) {
  const { always, times } = shows;
  const setTime = (i: number, time: Time | undefined) =>
    onShows({ always, times: times.flatMap((t, j) => (j !== i ? [t] : time ? [time] : [])) });
  const wrong = clash(times);
  const next = USUAL.find((t) => !clash([...times, t])) ?? USUAL[0];
  // The one for the rest of the time is the one that is there already.
  const other = fitting.find((l) => l.id !== always && !times.some((t) => t.layout === l.id)) ?? fitting[0];
  return (
    <>
      <ul class="times-of">
        {times.map((time, i) => (
          <TimeForm key={i} n={i + 1} time={time} fitting={fitting} onTime={(t) => setTime(i, t)} />
        ))}
        <li>
          <span class="when">{times.length > 0 ? t("The rest of the time") : t("All the time")}</span>
          <Which
            label={times.length > 0 ? t("Layout for the rest of the time") : t("Layout for all the time")}
            value={always}
            fitting={fitting}
            onPick={(id) => onShows({ always: id, times })}
          />
        </li>
      </ul>
      {wrong ? (
        <p class="wrong" role="status">
          {t("{problem}. Change one of them.", { problem: tell(wrong) })}
        </p>
      ) : null}
      <button
        type="button"
        class="more"
        disabled={times.length >= MAX_TIMES}
        onClick={() => onShows({ always, times: [...times, { layout: other.id, ...next }] })}
      >
        <Plus />
        {t("Add a time")}
      </button>
    </>
  );
}

function Which(p: { label: string; value: string; fitting: Library; onPick(id: string): void }) {
  return (
    <span class="which-one">
      <select aria-label={p.label} value={p.value} onChange={(e) => p.onPick(e.currentTarget.value)}>
        {p.fitting.map((l) => (
          <option key={l.id} value={l.id}>
            {layoutName(l)}
          </option>
        ))}
      </select>
      <a href={hashOf({ part: "layouts", layout: p.value })}>{t("Open")}</a>
    </span>
  );
}

const DAYS = { every: "Every day", weekdays: "Weekdays", weekends: "Weekends", some: "Some days" } as const;
const HOURS = { day: "All day", hours: "Between" } as const;
const setOf = (days: number[] | undefined): keyof typeof DAYS =>
  !days || days.length === 7
    ? "every"
    : days.join() === WEEKDAYS.join()
      ? "weekdays"
      : days.join() === WEEKEND.join()
        ? "weekends"
        : "some";

function TimeForm({ n, time, fitting, onTime }: { n: number; time: Time; fitting: Library; onTime(t: Time | undefined): void }) {
  // Monday to Friday, chosen one by one, is not to turn into "Weekdays" under the pointer.
  const [choosing, setChoosing] = useState(setOf(time.days) === "some");
  const nth = t("time {n}", { n });
  const { days, ...rest } = time;
  const setDays = (d: number[] | undefined) => onTime(d ? { ...rest, days: d } : rest);
  const hour = (label: string, key: "from" | "to") => (
    <input
      type="time"
      aria-label={`${label}, ${nth}`}
      value={time[key]}
      onInput={(e) => onTime({ ...time, [key]: e.currentTarget.value })}
    />
  );
  return (
    <li>
      <div class="when">
        <select
          aria-label={`${t("Days")}, ${nth}`}
          value={choosing ? "some" : setOf(days)}
          onChange={(e) => {
            const v = e.currentTarget.value as keyof typeof DAYS;
            setChoosing(v === "some");
            if (v !== "some") setDays(v === "every" ? undefined : v === "weekdays" ? WEEKDAYS : WEEKEND);
          }}
        >
          {(Object.keys(DAYS) as (keyof typeof DAYS)[]).map((key) => (
            <option key={key} value={key}>
              {t(DAYS[key])}
            </option>
          ))}
        </select>
        <select
          aria-label={`${t("Hours")}, ${nth}`}
          value={wholeDay(time) ? "day" : "hours"}
          onChange={(e) =>
            onTime({ ...time, ...(e.currentTarget.value === "day" ? { from: "00:00", to: "00:00" } : { from: "05:00", to: "12:00" }) })
          }
        >
          {(Object.keys(HOURS) as (keyof typeof HOURS)[]).map((key) => (
            <option key={key} value={key}>
              {t(HOURS[key])}
            </option>
          ))}
        </select>
        {wholeDay(time) ? null : (
          <span class="hours">
            {hour(t("From"), "from")}
            {t("and")}
            {hour(t("To"), "to")}
          </span>
        )}
      </div>
      <Which label={`${t("Layout")}, ${nth}`} value={time.layout} fitting={fitting} onPick={(layout) => onTime({ ...time, layout })} />
      <button type="button" class="drop" aria-label={t("Remove {what}", { what: nth })} onClick={() => onTime(undefined)}>
        <Cross />
      </button>
      {choosing ? (
        <Chips
          label={t("On#days")}
          options={DAY_NAMES.map((name, i) => ({ value: i + 1, name: t(name) }))}
          value={days ?? [1, 2, 3, 4, 5, 6, 7]}
          onChange={(d) => d.length > 0 && setDays([...d].sort())}
        />
      ) : null}
    </li>
  );
}
