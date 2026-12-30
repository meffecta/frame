import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { FRAMES, PANELS } from "../src/device/spec";
import { api, type EditorState, type FrameView } from "./api";
import { Choice, Field, Range } from "./fields";
import { type Said, Top, useGuard } from "./top";

const when = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const volts = (mv: number) => `${(mv / 1000).toFixed(2)} V`;

/** The frames there are, beside the settings of one of them. */
export function FrameList({ frames, chosen, onChoose, onAdd }: ListProps) {
  return (
    <nav class="shelf" aria-label="Frames">
      <ul class="places">
        {frames.map((f) => (
          <li key={f.name}>
            <button type="button" aria-current={f.name === chosen ? "page" : undefined} onClick={() => onChoose(f.name)}>
              {f.label}
              <small>{f.lastCall ? `Called ${when.format(new Date(f.lastCall))}` : "Has never called"}</small>
            </button>
          </li>
        ))}
        <li>
          <button type="button" aria-current={chosen === undefined ? "page" : undefined} onClick={onAdd}>
            <span aria-hidden="true">+ </span>Add a frame
          </button>
        </li>
      </ul>
    </nav>
  );
}
interface ListProps {
  frames: FrameView[];
  /** None of them: a new one is being added. */
  chosen?: string;
  onChoose(name: string): void;
  onAdd(): void;
}

interface Props {
  frame: FrameView;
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
          <button type="button" class="link" aria-label={`Copy the ${label}`} onClick={copy}>
            {copied === url ? "Copied" : "Copy"}
          </button>
        </dd>
      </>
    );
  };
  return (
    <>
      <h3>What to enter in the frame</h3>
      <p class="hint">
        On the frame's{" "}
        <a href={FIRMWARE} target="_blank" rel="noreferrer">
          own settings page
        </a>
        , in Chrome or Edge, over Bluetooth. The addresses and the password are the same for all frames.
      </p>
      <dl class="facts connection">
        {address("Download URL", "/frame.bmp")}
        {address("Settings JSON URL", "/settings.json")}
        <dt>HTTP user</dt>
        <dd>{user || "The user name above"}</dd>
        <dt>HTTP password</dt>
        <dd>The one stored as FRAME_PASSWORD</dd>
      </dl>
    </>
  );
}

/** What is set for one frame. What it shows is arranged elsewhere (arrange.tsx). */
export function FrameSettings({ frame, active, nav, list, onDirty, onState }: Props) {
  const [options, setOptions] = useState(frame.options);
  const [said, setSaid] = useState<Said>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const dirty = JSON.stringify(options) !== JSON.stringify(frame.options);
  useEffect(() => onDirty(dirty), [dirty]);
  useGuard(dirty);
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
      setSaid({ text: `Not saved. ${(e as Error).message}`, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const label = options.label?.trim();
    const wakeTimes = [...new Set(options.wakeTimes.filter(Boolean))].sort();
    act(
      () => api.saveFrame(frame.name, { ...options, label: label || undefined, wakeTimes }),
      (next) => {
        const now = next.frames.find((f) => f.name === frame.name);
        if (now) setOptions(now.options);
        setSaid({ text: "Saved. The frame gets it the next time it wakes." });
      },
    );
  };
  const { wakeTimes } = options;
  return (
    <div class="app page" hidden={!active}>
      <Top nav={nav} said={said ?? { text: dirty ? "Not saved yet." : "" }}>
        <button type="button" class="quiet" disabled={!dirty || busy} onClick={() => setOptions(frame.options)}>
          Undo changes
        </button>
        <button type="button" class="save" disabled={!dirty || busy} onClick={save}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </Top>
      {list}
      <main class="sheet">
        <div class="form">
          <h2>{frame.label}</h2>
          <dl class="facts">
            <dt>Model</dt>
            <dd>{PANELS[frame.model].name}</dd>
            <dt>User name</dt>
            <dd>{frame.name}</dd>
            <dt>Last called</dt>
            <dd>{frame.lastCall ? when.format(new Date(frame.lastCall)) : "Never"}</dd>
            {frame.lastCall ? (
              <>
                <dt>Wakes next</dt>
                <dd>{frame.nextWake}</dd>
              </>
            ) : null}
            {frame.batteryMv ? (
              <>
                <dt>Battery</dt>
                <dd>{volts(frame.batteryMv)}</dd>
              </>
            ) : null}
          </dl>

          <Field label="Name" help="What it is called here. Without one: its user name.">
            {(id) => (
              <input
                id={id}
                type="text"
                maxLength={40}
                value={options.label ?? ""}
                placeholder={frame.name}
                onInput={(e) => set({ label: e.currentTarget.value || undefined })}
              />
            )}
          </Field>
          <fieldset class="field times">
            <legend>Wakes at</legend>
            <ul>
              {wakeTimes.map((time, i) => (
                <li key={i}>
                  <input
                    type="time"
                    aria-label={`Time ${i + 1}`}
                    value={time}
                    onInput={(e) => set({ wakeTimes: wakeTimes.map((t, j) => (j === i ? e.currentTarget.value : t)) })}
                  />
                  <button
                    type="button"
                    class="drop"
                    aria-label={`Remove ${time || `time ${i + 1}`}`}
                    disabled={wakeTimes.length === 1}
                    onClick={() => set({ wakeTimes: wakeTimes.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" class="more" disabled={wakeTimes.length >= 24} onClick={() => set({ wakeTimes: [...wakeTimes, ""] })}>
              Add a time
            </button>
            <p class="help">It fetches a new picture each time. More often drains the battery sooner.</p>
          </fieldset>
          <Range
            label="Say that the battery is low below"
            help="On the picture. The frame stops updating at 4 V."
            value={options.lowBatteryMv}
            min={4000}
            max={5000}
            step={50}
            show={volts(options.lowBatteryMv)}
            onChange={(lowBatteryMv) => set({ lowBatteryMv })}
          />
          <Choice
            label="Turn the picture when the frame is turned"
            options={SETTING}
            value={shown(options.autoRotation)}
            onChange={(v) => set({ autoRotation: meant(v) })}
          />
          <Choice
            label="Wake when it is moved"
            options={SETTING}
            value={shown(options.motionWakeup)}
            onChange={(v) => set({ motionWakeup: meant(v) })}
          />
          <p class="help">"As it is" leaves what is set in the frame itself.</p>

          <Connection user={frame.name} />

          <h3>Moving to another address</h3>
          <p class="hint">
            Only when this service gets a new address. The frame is told once and calls there from then on. If the address is wrong, the
            frame can only be reached over Bluetooth.
          </p>
          <Field label="New address">
            {(id) => (
              <input
                id={id}
                type="text"
                maxLength={128}
                autocomplete="off"
                spellcheck={false}
                value={options.downloadUrl ?? ""}
                placeholder="https://…/frame.bmp"
                onInput={(e) => set({ downloadUrl: e.currentTarget.value || undefined })}
              />
            )}
          </Field>

          <h3>Remove</h3>
          <p class="hint">
            Its settings and both its layouts go. A frame that is still in use comes back by itself, with the standard ones.
          </p>
          {asking ? (
            <div class="buttons">
              <button type="button" class="sure" disabled={busy} onClick={() => act(() => api.removeFrame(frame.name))}>
                Remove {frame.label} for good
              </button>
              <button type="button" onClick={() => setAsking(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <button type="button" class="more risky" onClick={() => setAsking(true)}>
              Remove this frame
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
      setSaid({ text: `Not added. ${(e as Error).message}`, bad: true });
      setBusy(false);
    }
  };
  return (
    <div class="app page">
      <Top nav={nav} said={said} />
      {list}
      <main class="sheet">
        <form class="form" onSubmit={add}>
          <h2>Add a frame</h2>
          <p class="hint">
            A new frame shows up here by itself, the first time it calls. Give it a user name of its own. Add it here if you want to arrange
            it before that.
          </p>
          <Field label="User name" help="Exactly as in the frame's own settings, for example kitchen.">
            {(id) => (
              <input
                id={id}
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                maxLength={40}
                value={name}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            )}
          </Field>
          <Choice label="Model" options={FRAMES} value={model} name={(m) => PANELS[m].name} onChange={(m) => setModel(m)} />
          <button type="submit" class="more" disabled={!name.trim() || busy}>
            Add the frame
          </button>
          <Connection user={name.trim()} />
        </form>
      </main>
    </div>
  );
}
