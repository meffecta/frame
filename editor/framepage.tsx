import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { FRAMES, PANELS, pixelsOf } from "../src/device/spec";
import { problemIn } from "../src/shows";
import { api, type EditorState, type FrameView } from "./api";
import { Choice, Cross, Field, Plus, Range, TextInput } from "./fields";
import { hashOf } from "./place";
import { layoutName, PlanForm, wayName } from "./shows";
import { type Said, Top, useGuard } from "./top";
import { dated, numbered, rich, t, tell } from "./words";

const when = (iso: string) =>
  dated(new Date(iso), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const volts = (mv: number) => `${numbered(mv / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} V`;

/** The frames there are, beside the settings of one of them. */
export function FrameList({ frames, chosen, unsaved }: ListProps) {
  return (
    <nav class="shelf" aria-label={t("Frames")}>
      <ul class="places">
        {frames.map((f) => (
          <li key={f.name}>
            <a href={hashOf({ part: "frames", frame: f.name })} aria-current={f.name === chosen ? "page" : undefined}>
              {f.label}
              <small>
                {unsaved(f.name) ? t("Not saved") : f.lastCall ? t("Called {when}", { when: when(f.lastCall) }) : t("Has never called")}
              </small>
            </a>
          </li>
        ))}
        <li>
          <a href={hashOf({ part: "frames", add: true })} aria-current={chosen === undefined ? "page" : undefined}>
            <Plus />
            {t("Add a frame")}
          </a>
        </li>
      </ul>
    </nav>
  );
}
interface ListProps {
  frames: FrameView[];
  /** None of them: a new one is being added. */
  chosen?: string;
  unsaved(name: string): boolean;
}

interface Props {
  frame: FrameView;
  layouts: EditorState["layouts"];
  active: boolean;
  nav: ComponentChildren;
  list: ComponentChildren;
  onDirty(dirty: boolean): void;
  onState(state: EditorState): void;
}

const KEEP = "as it is";
const SETTING = [KEEP, "on", "off"] as const;
const shown = (v: boolean | undefined) => (v === undefined ? KEEP : v ? "on" : "off");
const meant = (v: (typeof SETTING)[number]) => (v === KEEP ? undefined : v === "on");

/** The same text for the same plan, in whatever order the ways were set. */
const showsText = (plan: FrameView["shows"]) => JSON.stringify(Object.entries(plan).sort(([a], [b]) => a.localeCompare(b)));

const FIRMWARE = "https://paperlesspaper.github.io/paperlesspaper-firmware-offline/";

/** What makes a frame call this service, under the names its own settings page has for it. */
function Connection({ user }: { user: string }) {
  const [copied, setCopied] = useState<string>();
  const address = (label: string, path: string) => {
    const url = `${location.origin}${path}`;
    const copy = () =>
      navigator.clipboard.writeText(url).then(
        () => setCopied(url),
        () => setCopied(undefined),
      );
    return (
      <>
        <dt>{label}</dt>
        <dd>
          <span class="address">{url}</span>
          <button type="button" class="link" aria-label={t("Copy the {what}", { what: label })} onClick={copy}>
            {copied === url ? t("Copied") : t("Copy")}
          </button>
        </dd>
      </>
    );
  };
  return (
    <>
      <h3>{t("What to enter in the frame")}</h3>
      <p class="hint">
        {rich(
          t(
            "On the frame's <a>own settings page</a>, in Chrome or Edge, over Bluetooth. The addresses and the password are the same for all frames.",
          ),
          {
            a: (words) => (
              <a href={FIRMWARE} target="_blank" rel="noreferrer">
                {words}
              </a>
            ),
          },
        )}
      </p>
      <dl class="facts connection">
        {address("Download URL", "/frame.bmp")}
        {address("Settings JSON URL", "/settings.json")}
        <dt>HTTP user</dt>
        <dd>{user || t("The user name above")}</dd>
        <dt>HTTP password</dt>
        <dd>{t("The one stored as FRAME_PASSWORD")}</dd>
      </dl>
    </>
  );
}

/** What the frame shows now, drawn by the backend. */
function Now({ frame, layouts, active }: Pick<Props, "frame" | "layouts" | "active">) {
  const shown = layouts.find((l) => l.id === frame.now);
  const [picture, setPicture] = useState<string>();
  useEffect(() => {
    if (!active || !shown) return;
    const abort = new AbortController();
    api.preview(frame.name, shown.layout, false, abort.signal).then(
      (png) =>
        setPicture((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(png);
        }),
      () => undefined,
    );
    return () => abort.abort();
  }, [active, shown, frame.name]);
  if (!shown) return null;
  const { width, height } = pixelsOf(shown.layout);
  return (
    <a class="now" href={hashOf({ part: "layouts", layout: shown.id })} style={{ aspectRatio: `${width} / ${height}` }}>
      {picture ? (
        <img src={picture} alt={t("{frame} with the layout {layout}", { frame: frame.label, layout: layoutName(shown) })} />
      ) : null}
    </a>
  );
}

/** One frame: what it shows and when, and what is set for it. The layouts themselves are arranged elsewhere (arrange.tsx). */
export function FramePage({ frame, layouts, active, nav, list, onDirty, onState }: Props) {
  const [opened, setOpened] = useState(frame);
  const [options, setOptions] = useState(frame.options);
  const [shows, setShows] = useState(frame.shows);
  const [said, setSaid] = useState<Said>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const dirty = JSON.stringify(options) !== JSON.stringify(opened.options) || showsText(shows) !== showsText(opened.shows);
  useEffect(() => onDirty(dirty), [dirty]);
  useGuard(dirty);
  const start = (f: FrameView) => {
    setOpened(f);
    setOptions(f.options);
    setShows(f.shows);
  };
  // An agent has changed what it shows. Unless something is being changed here, that is what to see.
  useEffect(() => {
    if (!dirty) start(frame);
  }, [frame]);
  const set = (change: Partial<FrameView["options"]>) => {
    setOptions((o) => ({ ...o, ...change }));
    setSaid(undefined);
  };
  const act = async (what: () => Promise<EditorState>, done?: (s: EditorState) => void) => {
    setBusy(true);
    try {
      const next = await what();
      onState(next);
      done?.(next);
    } catch (e) {
      setSaid({ text: t("Not saved. {why}", { why: (e as Error).message }), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const label = options.label?.trim();
    const wakeTimes = [...new Set(options.wakeTimes.filter(Boolean))].sort();
    const wrong = problemIn(shows);
    if (wrong) return setSaid({ text: t("Not saved. {why}", { why: `${tell(wrong)}.` }), bad: true });
    act(
      () =>
        api.saveFrame(frame.name, {
          options: { ...options, label: label || undefined, wakeTimes },
          shows,
          before: { shows: opened.shows },
        }),
      (next) => {
        const now = next.frames.find((f) => f.name === frame.name);
        if (now) start(now);
        setSaid({ text: now?.lastCall ? t("Saved. The frame gets it when it wakes, at {time}.", { time: now.nextWake }) : t("Saved.") });
      },
    );
  };
  const { wakeTimes } = options;
  const current = layouts.find((l) => l.id === frame.now);
  return (
    <div class="app page" hidden={!active}>
      <Top nav={nav} said={said ?? { text: dirty ? t("Not saved yet.") : "" }}>
        <button type="button" class="quiet" disabled={!dirty || busy} onClick={() => start(frame)}>
          {t("Undo changes")}
        </button>
        <button type="button" class="save" disabled={!dirty || busy} onClick={save}>
          {busy ? t("Saving…") : t("Save frame")}
        </button>
      </Top>
      {list}
      <main class="sheet">
        <div class="form roomy">
          <h2>{frame.label}</h2>
          <div class="overview">
            <Now frame={frame} layouts={layouts} active={active} />
            <dl class="facts">
              {current ? (
                <>
                  <dt>{t("Shows now")}</dt>
                  <dd>{layoutName(current)}</dd>
                </>
              ) : null}
              {frame.lastCall ? (
                <>
                  <dt>{t("Stands")}</dt>
                  <dd>{wayName(frame.stands)}</dd>
                </>
              ) : null}
              <dt>{t("Model")}</dt>
              <dd>{PANELS[frame.model].name}</dd>
              <dt>{t("User name")}</dt>
              <dd>{frame.name}</dd>
              <dt>{t("Last called")}</dt>
              <dd>{frame.lastCall ? when(frame.lastCall) : t("Never")}</dd>
              {frame.lastCall ? (
                <>
                  <dt>{t("Wakes next")}</dt>
                  <dd>{frame.nextWake}</dd>
                </>
              ) : null}
              {frame.batteryMv ? (
                <>
                  <dt>{t("Battery")}</dt>
                  <dd>{volts(frame.batteryMv)}</dd>
                </>
              ) : null}
            </dl>
          </div>

          <h3>{t("What it shows")}</h3>
          <p class="hint">
            {rich(
              t(
                "One layout for all the time, and others for certain days and hours. The frame wakes when a time starts and when it ends. Turn the frame, and it shows what is chosen for how it stands. Layouts are made under <a>Layouts</a>.",
              ),
              { a: (words) => <a href={hashOf({ part: "layouts" })}>{words}</a> },
            )}
          </p>
          <PlanForm
            frame={frame}
            plan={shows}
            layouts={layouts}
            onPlan={(p) => {
              setShows(p);
              setSaid(undefined);
            }}
          />

          <h3>{t("Settings")}</h3>

          <Field label={t("Name")} help={t("What it is called here. Without one: its user name.")}>
            {(id) => (
              <TextInput
                id={id}
                maxLength={40}
                value={options.label ?? ""}
                placeholder={frame.name}
                onText={(text) => set({ label: text || undefined })}
              />
            )}
          </Field>
          <fieldset class="field times">
            <legend>{t("Wakes at")}</legend>
            <ul>
              {wakeTimes.map((time, i) => (
                <li key={i}>
                  <input
                    type="time"
                    aria-label={t("time {n}", { n: i + 1 })}
                    value={time}
                    onInput={(e) => set({ wakeTimes: wakeTimes.map((t, j) => (j === i ? e.currentTarget.value : t)) })}
                  />
                  <button
                    type="button"
                    class="drop"
                    aria-label={t("Remove {what}", { what: time || t("time {n}", { n: i + 1 }) })}
                    disabled={wakeTimes.length === 1}
                    onClick={() => set({ wakeTimes: wakeTimes.filter((_, j) => j !== i) })}
                  >
                    <Cross />
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" class="more" disabled={wakeTimes.length >= 24} onClick={() => set({ wakeTimes: [...wakeTimes, ""] })}>
              <Plus />
              {t("Add a time")}
            </button>
            <p class="help">
              {t(
                "It fetches a new picture each time, and also when one of the times above starts or ends. More often drains the battery sooner.",
              )}
            </p>
          </fieldset>
          <Range
            label={t("Say that the battery is low below")}
            help={t("On the picture. The frame stops updating at 4 V.")}
            value={options.lowBatteryMv}
            min={4000}
            max={5000}
            step={50}
            show={volts(options.lowBatteryMv)}
            onChange={(lowBatteryMv) => set({ lowBatteryMv })}
          />
          <Choice
            label={t("Turn the picture when the frame is turned")}
            options={SETTING}
            value={shown(options.autoRotation)}
            onChange={(v) => set({ autoRotation: meant(v) })}
          />
          <p class="help">{t("Off: it always shows what is chosen for upright.")}</p>
          <Choice
            label={t("Wake when it is moved")}
            options={SETTING}
            value={shown(options.motionWakeup)}
            onChange={(v) => set({ motionWakeup: meant(v) })}
          />
          <p class="help">
            {t(
              'On: turn the frame, and it changes at once. Off: it does so the next time it wakes, or when you press its button. "As it is" leaves what is set in the frame itself.',
            )}
          </p>

          <Connection user={frame.name} />

          <h3>{t("Moving to another address")}</h3>
          <p class="hint">
            {t(
              "Only when this service gets a new address. The frame is told once and calls there from then on. If the address is wrong, the frame can only be reached over Bluetooth.",
            )}
          </p>
          <Field label={t("New address")}>
            {(id) => (
              <TextInput
                id={id}
                maxLength={128}
                autocomplete="off"
                spellcheck={false}
                value={options.downloadUrl ?? ""}
                placeholder="https://…/frame.bmp"
                onText={(text) => set({ downloadUrl: text || undefined })}
              />
            )}
          </Field>

          <h3>{t("Remove")}</h3>
          <p class="hint">
            {t("Its settings go, and the layouts stay. A frame that is still in use comes back by itself, with the standard layout.")}
          </p>
          {asking ? (
            <div class="buttons">
              <button type="button" class="sure" disabled={busy} onClick={() => act(() => api.removeFrame(frame.name))}>
                {t("Remove {name} for good", { name: frame.label })}
              </button>
              <button type="button" onClick={() => setAsking(false)}>
                {t("Keep it")}
              </button>
            </div>
          ) : (
            <button type="button" class="more risky" onClick={() => setAsking(true)}>
              {t("Remove this frame")}
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

/** A frame that has not called yet, to arrange beforehand. */
export function NewFrame({ nav, list, onAdded }: { nav: ComponentChildren; list: ComponentChildren; onAdded(s: EditorState): void }) {
  const [name, setName] = useState("");
  const [model, setModel] = useState<FrameView["model"]>("L");
  const [said, setSaid] = useState<Said>();
  const [busy, setBusy] = useState(false);
  const add = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      onAdded(await api.addFrame(name.trim(), model));
    } catch (e) {
      setSaid({ text: t("Not added. {why}", { why: (e as Error).message }), bad: true });
      setBusy(false);
    }
  };
  return (
    <div class="app page">
      <Top nav={nav} said={said} />
      {list}
      <main class="sheet">
        <form class="form" onSubmit={add}>
          <h2>{t("Add a frame")}</h2>
          <p class="hint">
            {t(
              "A new frame shows up here by itself, the first time it calls. Give it a user name of its own. Add it here if you want to arrange it before that.",
            )}
          </p>
          <Field label={t("User name")} help={t("Exactly as in the frame's own settings, for example kitchen.")}>
            {(id) => (
              <TextInput id={id} autocomplete="off" autocapitalize="off" spellcheck={false} maxLength={40} value={name} onText={setName} />
            )}
          </Field>
          <Choice label={t("Model")} options={FRAMES} value={model} name={(m) => PANELS[m].name} onChange={(m) => setModel(m)} />
          <button type="submit" class="more" disabled={!name.trim() || busy}>
            <Plus />
            {t("Add the frame")}
          </button>
          <Connection user={name.trim()} />
        </form>
      </main>
    </div>
  );
}
