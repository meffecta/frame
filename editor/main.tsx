import "./editor.css";
import { render } from "preact";
import { useEffect, useId, useMemo, useState } from "preact/hooks";
import { ORIENTATIONS, type Orientation } from "../src/device/spec";
import { api, type EditorState } from "./api";
import { Arrange } from "./arrange";
import { ContentPage, type Section } from "./contentpage";
import { FrameList, FrameSettings, NewFrame } from "./framepage";
import type { Said } from "./top";
import { choicesFrom, shelfOf } from "./widgets";

/** One of a few. `unsaved` says which of the others have changes that are not saved. */
function Pick<T extends string>(p: {
  legend: string;
  options: Record<T, string>;
  value: T | undefined;
  unsaved(o: T): boolean;
  onPick(o: T): void;
}) {
  const name = useId();
  return (
    <fieldset class="pick">
      <legend>{p.legend}</legend>
      {(Object.keys(p.options) as T[]).map((o) => (
        <label key={o}>
          <input type="radio" name={name} checked={o === p.value} onChange={() => p.onPick(o)} />
          <span>
            {p.options[o]}
            {o !== p.value && p.unsaved(o) ? " (not saved)" : ""}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

const PARTS = { frames: "Frames", content: "Content" };
/** What there is to see of a frame: what it shows each way up, and its settings. */
const TABS = { portrait: "Upright", landscape: "On its side", settings: "Settings" };
type Tab = keyof typeof TABS;
const isWay = (tab: Tab): tab is Orientation => tab !== "settings";
const keyOf = (frame: string, tab: Tab) => `${tab} ${frame}`;

interface AppProps {
  first: EditorState;
  /** After an import: how it went. The editor then opens where it was done. */
  said?: Said;
  onRestored(state: EditorState, said: Said): void;
}

/**
 * The editor has two parts: the content, which all frames share, and the
 * frames. What has been opened stays open beside what is on the screen, so
 * nothing that is not saved is lost by looking at something else.
 */
function App({ first, said, onRestored }: AppProps) {
  const [state, setState] = useState(first);
  const [part, setPart] = useState<keyof typeof PARTS>(said ? "content" : "frames");
  const [chosen, setChosen] = useState(first.frames[0].name);
  const [tab, setTab] = useState<Tab>(first.frames[0].stands);
  const [adding, setAdding] = useState(false);
  const [section, setSection] = useState<Section>(said ? "file" : first.content.settings.timezone ? "people" : "general");
  const [visited, setVisited] = useState<string[]>([]);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const shelf = useMemo(() => shelfOf(state.shelf), [state.shelf]);
  const choices = useMemo(() => choicesFrom(state.content), [state.content]);

  // A frame that has been removed is not there to look at.
  const frame = state.frames.find((f) => f.name === chosen) ?? state.frames[0];
  const now = part === "content" ? "content" : adding ? "" : keyOf(frame.name, tab);
  const open = now && !visited.includes(now) ? [...visited, now] : visited;
  useEffect(() => setVisited(open), [now]);

  // Agents write notes and lists too. Coming back to the page shows what they have written.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") api.state().then(setState, () => undefined);
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  const mark = (key: string) => (d: boolean) => setDirty((all) => ({ ...all, [key]: d }));
  const unsaved = (name: string) => (Object.keys(TABS) as Tab[]).some((t) => dirty[keyOf(name, t)]);
  const goTo = (name: string) => {
    const next = state.frames.find((f) => f.name === name);
    if (!next) return;
    setChosen(name);
    setAdding(false);
    if (isWay(tab)) setTab(next.stands);
  };
  const nav = (
    <>
      <Pick
        legend="Part of the editor"
        options={PARTS}
        value={part}
        unsaved={(p) => (p === "content" ? dirty.content === true : state.frames.some((f) => unsaved(f.name)))}
        onPick={(p) => setPart(p)}
      />
      {part === "frames" && !adding ? (
        <>
          <select class="which" aria-label="Which frame" value={frame.name} onChange={(e) => goTo(e.currentTarget.value)}>
            {state.frames.map((f) => (
              <option key={f.name} value={f.name}>
                {f.label}
                {f.name !== frame.name && unsaved(f.name) ? " (not saved)" : ""}
              </option>
            ))}
          </select>
          <Pick
            legend="What to see of it"
            options={TABS}
            value={tab}
            unsaved={(t) => dirty[keyOf(frame.name, t)] === true}
            onPick={(t) => setTab(t)}
          />
        </>
      ) : null}
    </>
  );
  const list = <FrameList frames={state.frames} chosen={adding ? undefined : frame.name} onChoose={goTo} onAdd={() => setAdding(true)} />;

  return (
    <>
      {open.includes("content") ? (
        <ContentPage
          key="content"
          state={state}
          section={section}
          active={now === "content"}
          nav={nav}
          onSection={setSection}
          onDirty={mark("content")}
          onState={setState}
          onRestored={onRestored}
          start={said}
        />
      ) : null}
      {state.frames.flatMap((f) => {
        const key = keyOf(f.name, "settings");
        const common = { frame: f, nav, onState: setState };
        return [
          ...ORIENTATIONS.map((o) => ({ o, key: keyOf(f.name, o) }))
            .filter((x) => open.includes(x.key))
            .map((x) => (
              <Arrange
                {...common}
                key={x.key}
                state={state}
                orientation={x.o}
                shelf={shelf}
                choices={choices}
                active={now === x.key}
                onDirty={mark(x.key)}
                onContent={(s) => {
                  setSection(s);
                  setPart("content");
                }}
              />
            )),
          ...(open.includes(key) ? [<FrameSettings {...common} key={key} list={list} active={now === key} onDirty={mark(key)} />] : []),
        ];
      })}
      {now === "" ? (
        <NewFrame
          nav={nav}
          list={list}
          onAdded={(next) => {
            const added = next.frames.find((f) => !state.frames.some((old) => old.name === f.name));
            setState(next);
            setAdding(false);
            if (added) setChosen(added.name);
          }}
        />
      ) : null}
    </>
  );
}

/** An import changes all there is, so the editor starts over with it. */
function Main({ first }: { first: EditorState }) {
  const [now, setNow] = useState<{ n: number; state: EditorState; said?: Said }>({ n: 0, state: first });
  return (
    <App key={now.n} first={now.state} said={now.said} onRestored={(state, said) => setNow((old) => ({ n: old.n + 1, state, said }))} />
  );
}

const root = document.getElementById("app")!;
render(<p class="opening">Opening the editor…</p>, root);
api
  .state()
  .then((state) => render(<Main first={state} />, root))
  .catch((e: Error) => render(<p class="opening">The editor could not open. {e.message}</p>, root));
