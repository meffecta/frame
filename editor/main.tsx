import "./editor.css";
import { type ComponentChildren, render } from "preact";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "preact/hooks";
import { BOARDS, type Board, boardKey, FRAMES, ORIENTATIONS, type Orientation, PANELS, pixelsOf, sizeOf } from "../src/device/spec";
import type { AnyWidget, Layout } from "../src/layout/schema";
import { api, type EditorState } from "./api";
import { codesOf, type Photo, readPhoto } from "./images";
import { add, fit, move, remove, type Spot, setInk, setPage, setRow, setWidget, type Target } from "./model";
import { PagePanel, ShelfPanel, WidgetPanel } from "./panels";
import { PLAIN, pack } from "./photo";
import { Picture, targetAt } from "./picture";
import { type Shelf, shelfOf, type WidgetSchema, widgetSchemas } from "./widgets";

/** What undo goes back to. The photo is kept beside the layout: it gets an id only when it is saved. */
interface Work {
  layout: Layout;
  photo?: Photo;
}

/** A widget on its way to a new place, from the shelf or from elsewhere on the frame. */
interface Held {
  widget: AnyWidget;
  from?: Spot;
  x: number;
  y: number;
  target?: Target;
}

const text = (l: Layout) => JSON.stringify(l);
const bare = ({ background: _, ...layout }: Layout): Layout => layout;
const same = (a: Work, b: Work) => a.photo === b.photo && text(a.layout) === text(b.layout);

interface Opened {
  work: Work;
  /** The photo it had could not be loaded. */
  lost: boolean;
}

async function open(saved: Layout): Promise<Opened> {
  const layout = bare(saved);
  if (!saved.background) return { work: { layout }, lost: false };
  try {
    const { edit, source } = await api.background(saved.background);
    const photo = { bitmap: await createImageBitmap(source), source, edit, size: pixelsOf(layout), id: saved.background };
    return { work: { layout, photo }, lost: false };
  } catch {
    return { work: { layout }, lost: true };
  }
}

const WAYS: Record<Orientation, string> = { portrait: "Upright", landscape: "On its side" };

/** One of a few. `unsaved` says which of the others have changes that are not saved. */
function Pick<T extends string>(p: {
  legend: string;
  options: readonly T[];
  value: T;
  label(o: T): string;
  unsaved(o: T): boolean;
  onPick(o: T): void;
}) {
  const name = useId();
  return (
    <fieldset class="pick">
      <legend>{p.legend}</legend>
      {p.options.map((o) => (
        <label key={o}>
          <input type="radio" name={name} checked={o === p.value} onChange={() => p.onPick(o)} />
          <span>
            {p.label(o)}
            {o !== p.value && p.unsaved(o) ? " (not saved)" : ""}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Each frame has a layout for each way it can stand. All are open, and one of them is on the screen. */
function App({ state, opened }: { state: EditorState; opened: Record<string, Opened> }) {
  const [board, setBoard] = useState(state.inUse[0]);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const shelf = useMemo(() => shelfOf(state.shelf), [state]);
  const schemas = useMemo(() => widgetSchemas(state.schema), [state]);
  const switches = (
    <>
      <Pick
        legend="Which frame"
        options={FRAMES}
        value={board.frame}
        label={(f) => PANELS[f].name}
        unsaved={(frame) => ORIENTATIONS.some((orientation) => dirty[boardKey({ frame, orientation })])}
        onPick={(frame) => setBoard({ ...board, frame })}
      />
      <Pick
        legend="How it stands"
        options={ORIENTATIONS}
        value={board.orientation}
        label={(o) => WAYS[o]}
        unsaved={(orientation) => dirty[boardKey({ ...board, orientation })]}
        onPick={(orientation) => setBoard({ ...board, orientation })}
      />
    </>
  );
  return (
    <>
      {BOARDS.map((b) => {
        const key = boardKey(b);
        return (
          <Editor
            key={key}
            active={key === boardKey(board)}
            use={useOf(b, state.inUse)}
            shelf={shelf}
            schemas={schemas}
            presets={state.presets.filter((l) => boardKey(l) === key)}
            wakes={state.nextWake}
            start={opened[key].work}
            lost={opened[key].lost}
            switches={switches}
            onDirty={(d) => setDirty((all) => ({ ...all, [key]: d }))}
          />
        );
      })}
    </>
  );
}

/** Whether the frame shows this board: it does now, it would if it were turned, or there is no such frame. */
type Use = "now" | "turned" | "none";
function useOf(board: Board, inUse: Board[]): Use {
  const frame = inUse.find((b) => b.frame === board.frame);
  if (!frame) return "none";
  return frame.orientation === board.orientation ? "now" : "turned";
}

interface Props {
  /** On the screen. */
  active: boolean;
  use: Use;
  shelf: Shelf;
  schemas: Record<string, WidgetSchema>;
  presets: Layout[];
  wakes: string;
  start: Work;
  lost: boolean;
  /** To go to another board. */
  switches: ComponentChildren;
  onDirty(dirty: boolean): void;
}

function Editor({ active, use, shelf, schemas, presets, wakes, start, lost, switches, onDirty }: Props) {
  const [work, setWork] = useState(start);
  const [saved, setSaved] = useState(start);
  const [draft, setDraft] = useState<Layout>();
  const [past, setPast] = useState<Work[]>([]);
  const [future, setFuture] = useState<Work[]>([]);
  const [selected, setSelected] = useState<Spot>();
  const [adjusting, setAdjusting] = useState(false);
  const [held, setHeld] = useState<Held>();
  const [board, setBoard] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | undefined>(
    lost ? { text: "The background photo could not be loaded. Choose it again, or save without it.", bad: true } : undefined,
  );
  const [nextWake, setNextWake] = useState(wakes);
  const picture = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ key: "", at: 0 });

  const current = useRef(work);
  current.current = work;
  const layout = draft ?? work.layout;
  const size = sizeOf(layout);
  const { name } = PANELS[layout.frame];
  const dirty = !same(work, saved) || lost;
  useEffect(() => onDirty(dirty), [dirty]);
  const spot = selected && layout.rows[selected.row]?.widgets[selected.at] ? selected : undefined;

  /** Make a change that can be undone. Changes with the same `key` in quick succession count as one. */
  const change = useCallback((next: Work, key = "") => {
    const work = current.current;
    setDraft(undefined);
    if (same(next, work)) return;
    const now = Date.now();
    const more = key !== "" && key === latest.current.key && now - latest.current.at < 1200;
    latest.current = { key, at: now };
    if (!more) setPast((p) => [...p.slice(-99), work]);
    setFuture([]);
    setWork(next);
    setMessage(undefined);
  }, []);
  const setLayout = (l: Layout, key?: string) => change({ ...work, layout: l }, key);

  const step = (from: Work[], setFrom: (w: Work[]) => void, setTo: (f: (w: Work[]) => Work[]) => void) => {
    const next = from.at(-1);
    if (!next) return;
    setFrom(from.slice(0, -1));
    setTo((t) => [...t, work]);
    setWork(next);
    setSelected(undefined);
    latest.current = { key: "", at: 0 };
  };
  const undo = () => step(past, setPast, setFuture);
  const redo = () => step(future, setFuture, setPast);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(undefined);
        setAdjusting(false);
      }
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof HTMLInputElement && e.target.type === "text") return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);

  // The board is drawn by the backend, with today's data and the same code that draws it for the frame.
  const wanted = `${work.photo ? 1 : 0}${text(layout)}`;
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const url = URL.createObjectURL(await api.preview(layout, work.photo !== undefined, abort.signal));
        setBoard((old) => {
          if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
          return url;
        });
        setBusy(false);
      } catch (e) {
        if (abort.signal.aborted) return;
        setBusy(false);
        setMessage({ text: (e as Error).message, bad: true });
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [wanted, active]);

  /** Start carrying a widget. It stays a click until the pointer has moved a little. */
  const hold = (e: PointerEvent, widget: AnyWidget, from?: Spot) => {
    if (e.button !== 0) return;
    const { clientX, clientY } = e;
    let now: Held | undefined;
    const onMove = (m: PointerEvent) => {
      if (!now && Math.hypot(m.clientX - clientX, m.clientY - clientY) < 6) return;
      const box = picture.current!.getBoundingClientRect();
      const scale = box.width / size.width;
      const target = targetAt(work.layout, (m.clientX - box.left) / scale, (m.clientY - box.top) / scale, from);
      now = { widget, from, x: m.clientX, y: m.clientY, target };
      setHeld(now);
    };
    const end = (drop: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (!now) return;
      setHeld(undefined);
      // The click that follows letting go is not a click on a widget.
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      if (drop && now.target) place(widget, now.target, from);
    };
    const swallow = (c: Event) => c.stopPropagation();
    const onUp = () => end(true);
    const onCancel = () => end(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const place = (widget: AnyWidget, target: Target, from?: Spot) => {
    const r = from ? move(work.layout, from, target, shelf) : add(work.layout, widget, target, shelf);
    if (!r.spot || r.layout === work.layout) {
      setMessage({ text: "There is no room for that. Remove something first, or make the rows lower.", bad: true });
      return;
    }
    setLayout(r.layout);
    setSelected(r.spot);
    setAdjusting(false);
  };

  const take = async (file: File) => {
    try {
      const { bitmap, source } = await readPhoto(file);
      change({ ...work, photo: { bitmap, source, size: pixelsOf(layout), edit: PLAIN } });
      setSelected(undefined);
      setAdjusting(true);
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    }
  };

  const save = async () => {
    setSaving(true);
    setMessage(undefined);
    try {
      let { photo } = work;
      if (photo && !photo.id) {
        photo = { ...photo, id: await api.addBackground(pack(codesOf(photo)), photo.source, photo.edit, layout) };
      }
      const state = await api.save(photo ? { ...work.layout, background: photo.id } : work.layout);
      const kept = { layout: work.layout, photo };
      setSaved(kept);
      setWork((w) => (w === work ? kept : w));
      setNextWake(state.nextWake);
      setMessage({
        text: {
          now: `Saved. The frame shows it at ${state.nextWake}, or right away if you press its button twice.`,
          turned: "Saved. The frame shows it when you turn it this way.",
          none: `Saved. An ${name} shows it when it is connected.`,
        }[use],
      });
    } catch (e) {
      setMessage({ text: `Not saved. ${(e as Error).message}`, bad: true });
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${JSON.stringify({ $schema: "./layout.schema.json", ...work.layout }, null, 2)}\n`);
      setMessage({ text: work.photo ? "Copied. The photo is not part of the file." : "Copied." });
    } catch {
      setMessage({ text: "The browser did not allow copying.", bad: true });
    }
  };

  const chosen = spot ? layout.rows[spot.row].widgets[spot.at] : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a photo can be dropped anywhere, and "Choose a photo" does the same
    <div
      class={held ? "app carrying" : "app"}
      hidden={!active}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer?.files[0];
        if (file) take(file);
      }}
    >
      <header class="top">
        <h1>Frame</h1>
        {switches}
        <p class={message?.bad ? "message bad" : "message"} role="status">
          {message?.text ??
            (dirty
              ? "Not saved yet."
              : {
                  now: `The frame wakes next at ${nextWake}.`,
                  turned: "The frame stands the other way now.",
                  none: `No ${name} has asked for a picture yet.`,
                }[use])}
        </p>
        <button type="button" class="quiet" disabled={past.length === 0} onClick={undo}>
          Undo
        </button>
        <button type="button" class="quiet" disabled={future.length === 0} onClick={redo}>
          Redo
        </button>
        <button type="button" class="save" disabled={!dirty || saving} onClick={save}>
          {saving ? "Saving…" : "Save to frame"}
        </button>
      </header>
      <ShelfPanel
        shelf={shelf}
        onHold={(e, item) => hold(e, item.fresh)}
        onAdd={(item) => place(item.fresh, { newRow: spot ? spot.row + 1 : work.layout.rows.length })}
      />
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape does the same */}
      <main
        class="wall"
        style={{ "--ratio": size.height / size.width }}
        onClick={(e) => {
          if (!(e.target as Element).closest(".picture")) setSelected(undefined);
        }}
      >
        <Picture
          layout={layout}
          shelf={shelf}
          photo={work.photo}
          board={board}
          busy={busy}
          selected={spot}
          target={held?.target}
          moving={held?.from}
          adjusting={adjusting}
          picture={picture}
          onSelect={setSelected}
          onHold={(e, s) => hold(e, work.layout.rows[s.row].widgets[s.at], s)}
          onLayout={(l, done) => (done ? setLayout(l) : setDraft(l))}
          onPhoto={(photo) => change({ ...work, photo }, "photo")}
          onRemove={(s) => {
            setLayout(remove(work.layout, s));
            setSelected(undefined);
          }}
        />
      </main>
      {spot && chosen ? (
        <WidgetPanel
          layout={layout}
          spot={spot}
          item={shelf[chosen.type]}
          schema={schemas[chosen.type]}
          photo={work.photo !== undefined}
          onWidget={(c, key) => setLayout(setWidget(work.layout, spot, c), `${spot.row}.${spot.at}.${key}`)}
          onRow={(c) => setLayout(setRow(work.layout, spot.row, c), `row${spot.row}`)}
          onMove={(t) => place(chosen, t, spot)}
          onRemove={() => {
            setLayout(remove(work.layout, spot));
            setSelected(undefined);
          }}
          onClose={() => setSelected(undefined)}
        />
      ) : (
        <PagePanel
          layout={layout}
          photo={work.photo}
          presets={presets}
          shelf={shelf}
          adjusting={adjusting}
          onAdjust={setAdjusting}
          onFile={take}
          onPhoto={(photo) => {
            if (!photo) setAdjusting(false);
            change({ ...work, photo }, photo ? "photo" : "");
          }}
          onPage={(c, key) => setLayout(setPage(work.layout, c), key)}
          onInk={(ink) => setLayout(setInk(work.layout, ink))}
          onPreset={(l) => setLayout(fit(bare(l)))}
          onCopy={copy}
        />
      )}
      {held ? (
        <div class="carried" style={{ left: `${held.x}px`, top: `${held.y}px` }}>
          {shelf[held.widget.type].name}
        </div>
      ) : null}
    </div>
  );
}

const root = document.getElementById("app")!;
render(<p class="opening">Opening the editor…</p>, root);
api
  .state()
  .then(async (state) => {
    const opened = await Promise.all(Object.entries(state.layouts).map(async ([key, layout]) => [key, await open(layout)] as const));
    render(<App state={state} opened={Object.fromEntries(opened)} />, root);
  })
  .catch((e: Error) => render(<p class="opening">The editor could not open. {e.message}</p>, root));
