import "./editor.css";
import { render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { LanguageCode } from "../languages/index";
import { boardKey } from "../src/device/spec";
import { api, type EditorState } from "./api";
import { Arrange } from "./arrange";
import { ContentPage, isSection, type Section } from "./contentpage";
import { FrameList, FramePage, NewFrame } from "./framepage";
import { Gallery, NewLayout } from "./gallery";
import { go, hashOf, type Place, placeOf } from "./place";
import { boardName, boardsOf, layoutName } from "./shows";
import type { Said } from "./top";
import { choicesFrom, shelfOf } from "./widgets";
import { preferred, remember, speak, t } from "./words";

const PARTS = { frames: "Frames", layouts: "Layouts", content: "Content" } as const;
type Part = keyof typeof PARTS;

interface AppProps {
  first: EditorState;
  /** After an import: how it went. */
  said?: Said;
  onRestored(state: EditorState, said: Said): void;
}

/**
 * The editor has three parts. Frames: what each shows and when, and its
 * settings. Layouts: what they show, arranged. Content: what is in them, the
 * same for all. What has been opened stays open beside what is on the screen,
 * so nothing that is not saved is lost by looking at something else.
 */
function App({ first, said, onRestored }: AppProps) {
  const [state, setState] = useState(first);
  const [place, setPlace] = useState<Place>(placeOf(location.hash));
  const [visited, setVisited] = useState<string[]>([]);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const shelf = useMemo(() => shelfOf(state.shelf), [state.shelf]);
  const choices = useMemo(() => choicesFrom(state.content), [state.content]);
  useEffect(() => {
    const look = () => setPlace(placeOf(location.hash));
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);

  // Going back to a part goes to where you were in it. The layouts have a page of their own to come back to.
  const last = useRef<{ frame: string; section: Section }>({
    frame: first.frames[0].name,
    section: first.content.settings.timezone ? "people" : "general",
  });
  if (place.part === "frames" && "frame" in place && state.frames.some((f) => f.name === place.frame)) last.current.frame = place.frame!;
  if (place.part === "content" && isSection(place.section)) last.current.section = place.section;
  const { section } = last.current;
  // One that has been removed is not there to look at.
  const frame = state.frames.find((f) => f.name === last.current.frame) ?? state.frames[0];
  const layout = place.part === "layouts" && "layout" in place ? state.layouts.find((l) => l.id === place.layout) : undefined;
  const board = place.part === "layouts" && "board" in place ? boardsOf(state).find((b) => boardKey(b) === place.board) : undefined;
  const adding = place.part === "frames" && "add" in place;

  const now =
    place.part === "content"
      ? "content"
      : place.part === "layouts"
        ? layout
          ? `layout ${layout.id}`
          : ""
        : adding
          ? ""
          : `frame ${frame.name}`;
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

  const setLanguage = async (code: LanguageCode) => {
    remember(code);
    await speak(code);
    // Drawn again with the words there are now, and then with what the backend says too.
    setState((s) => ({ ...s }));
    api.state().then(setState, () => undefined);
  };
  const mark = (key: string) => (d: boolean) => setDirty((all) => ({ ...all, [key]: d }));
  /** What has gone, or is to be opened anew. */
  const close = (key: string) => {
    setVisited((v) => v.filter((k) => k !== key));
    setDirty(({ [key]: _, ...others }) => others);
  };
  const unsaved: Record<Part, boolean> = {
    frames: state.frames.some((f) => dirty[`frame ${f.name}`]),
    layouts: state.layouts.some((l) => dirty[`layout ${l.id}`]),
    content: dirty.content === true,
  };
  const places: Record<Part, Place> = {
    frames: { part: "frames", frame: frame.name },
    layouts: { part: "layouts" },
    content: { part: "content", section },
  };
  const nav = (
    <>
      <nav class="pick" aria-label={t("Parts of the editor")}>
        {(Object.keys(PARTS) as Part[]).map((p) => (
          <a key={p} href={hashOf(places[p])} aria-current={p === place.part ? "page" : undefined}>
            {t(PARTS[p])}
            {p !== place.part && unsaved[p] ? ` (${t("not saved")})` : ""}
          </a>
        ))}
      </nav>
      {layout ? (
        <select
          class="which"
          aria-label={t("Which layout")}
          value={layout.id}
          onChange={(e) => go({ part: "layouts", layout: e.currentTarget.value })}
        >
          {boardsOf(state).map((b) => (
            <optgroup key={boardKey(b)} label={boardName(b)}>
              {state.layouts
                .filter((l) => boardKey(l.layout) === boardKey(b))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {layoutName(l)}
                    {l !== layout && dirty[`layout ${l.id}`] ? ` (${t("not saved")})` : ""}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      ) : null}
    </>
  );
  const list = (
    <FrameList frames={state.frames} chosen={adding ? undefined : frame.name} unsaved={(name) => dirty[`frame ${name}`] === true} />
  );

  return (
    <>
      {open.includes("content") ? (
        <ContentPage
          key="content"
          state={state}
          section={section}
          active={now === "content"}
          nav={nav}
          onSection={(s) => go({ part: "content", section: s })}
          onDirty={mark("content")}
          onState={setState}
          onRestored={onRestored}
          onLanguage={setLanguage}
          start={said}
        />
      ) : null}
      {state.layouts
        .map((l) => ({ l, key: `layout ${l.id}` }))
        .filter(({ key }) => open.includes(key))
        .map(({ l, key }) => (
          <Arrange
            key={key}
            state={state}
            chosen={l}
            nav={nav}
            shelf={shelf}
            choices={choices}
            active={now === key}
            onDirty={mark(key)}
            onState={setState}
            onContent={(s) => go({ part: "content", section: s })}
            onAdded={(next, id) => {
              setState(next);
              go({ part: "layouts", layout: id });
            }}
            onRemoved={(next) => {
              setState(next);
              go({ part: "layouts" });
              close(key);
            }}
          />
        ))}
      {state.frames
        .map((f) => ({ f, key: `frame ${f.name}` }))
        .filter(({ key }) => open.includes(key))
        .map(({ f, key }) => (
          <FramePage
            key={key}
            frame={f}
            layouts={state.layouts}
            nav={nav}
            list={list}
            active={now === key}
            onDirty={mark(key)}
            onState={setState}
          />
        ))}
      {adding ? (
        <NewFrame
          nav={nav}
          list={list}
          onAdded={(next) => {
            const added = next.frames.find((f) => !state.frames.some((old) => old.name === f.name));
            setState(next);
            go({ part: "frames", frame: added?.name });
          }}
        />
      ) : null}
      {place.part === "layouts" && board ? (
        <NewLayout
          key={boardKey(board)}
          state={state}
          shelf={shelf}
          nav={nav}
          board={board}
          onAdded={(next, id) => {
            setState(next);
            go({ part: "layouts", layout: id });
          }}
        />
      ) : null}
      {place.part === "layouts" && !layout && !board ? (
        <Gallery state={state} shelf={shelf} nav={nav} unsaved={(id) => dirty[`layout ${id}`] === true} />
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
const open = async () => {
  // Without its words the editor is in English, which is better than not at all.
  await speak(preferred()).catch(() => undefined);
  render(<p class="opening">{t("Opening the editor…")}</p>, root);
  try {
    render(<Main first={await api.state()} />, root);
  } catch (e) {
    render(<p class="opening">{t("The editor could not open. {why}", { why: (e as Error).message })}</p>, root);
  }
};
open();
