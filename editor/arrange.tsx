import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { boardKey, pixelsOf, sizeOf } from "../src/device/spec";
import type { AnyWidget, Layout } from "../src/layout/schema";
import { api, type EditorState } from "./api";
import { codesOf, type Photo, readPhoto } from "./images";
import { add, fit, move, remove, type Spot, setInk, setPage, setRow, setWidget, type Target } from "./model";
import { PagePanel, ShelfPanel, WidgetPanel } from "./panels";
import { PLAIN, pack } from "./photo";
import { Picture, targetAt } from "./picture";
import { layoutName, usesOf, whenShown } from "./shows";
import { type Said, Top, useGuard } from "./top";
import { type Choices, type Shelf, type ShelfItem, type Source, suited, widgetSchemas } from "./widgets";
import { t } from "./words";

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
/** What it is called is not to be seen on it. */
const seen = ({ name: _, ...l }: Layout) => JSON.stringify(l);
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
    const { edit, photo } = await api.background(saved.background);
    const bitmap = await createImageBitmap(await api.photo(photo));
    return { work: { layout, photo: { bitmap, source: photo, edit, size: pixelsOf(layout), id: saved.background } }, lost: false };
  } catch {
    return { work: { layout }, lost: true };
  }
}

interface Props {
  state: EditorState;
  /** The one to arrange. */
  chosen: EditorState["layouts"][number];
  shelf: Shelf;
  choices: Choices;
  /** On the screen. It stays open when another is, with what is not saved. */
  active: boolean;
  /** To go to another part of the editor. */
  nav: ComponentChildren;
  onDirty(dirty: boolean): void;
  onState(state: EditorState): void;
  onContent(part: Source): void;
  /** A copy has been made of it. */
  onAdded(state: EditorState, id: string): void;
  /** It is gone, or back to how it came. */
  onRemoved(state: EditorState): void;
}

/** One layout: what is on it, and where. */
export function Arrange(p: Props) {
  const [opened, setOpened] = useState<Opened & { n: number }>();
  const { layout } = p.chosen;
  const dirty = useRef(false);
  const mine = useRef("");
  // An agent can have changed it. That is what to see, unless it is being changed here.
  useEffect(() => {
    if (opened && (dirty.current || mine.current === text(layout))) return;
    let left = false;
    open(layout).then((o) => !left && setOpened((old) => ({ ...o, n: (old?.n ?? 0) + 1 })));
    return () => {
      left = true;
    };
  }, [text(layout)]);
  const onDirty = (d: boolean) => {
    dirty.current = d;
    p.onDirty(d);
  };
  const onState = (state: EditorState) => {
    const now = state.layouts.find((l) => l.id === p.chosen.id);
    if (now) mine.current = text(now.layout);
    p.onState(state);
  };
  if (opened) return <Editor {...p} key={opened.n} onDirty={onDirty} onState={onState} start={opened.work} lost={opened.lost} />;
  return (
    <div class="app" hidden={!p.active}>
      <Top nav={p.nav} said={{ text: t("Opening…") }} />
    </div>
  );
}

function Editor(p: Props & { start: Work; lost: boolean }) {
  const { state, chosen: view, shelf, choices, active, start, lost, onDirty, onState, onContent } = p;
  const { id } = view;
  const uses = usesOf(state.frames, id);
  const schemas = useMemo(() => widgetSchemas(state.schema), [state.schema]);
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
  const [message, setMessage] = useState<Said | undefined>(
    lost ? { text: t("The background photo could not be loaded. Choose it again, or save without it."), bad: true } : undefined,
  );
  const picture = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ key: "", at: 0 });

  const current = useRef(work);
  current.current = work;
  const layout = draft ?? work.layout;
  const size = sizeOf(layout);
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

  useGuard(dirty);

  // The board is drawn by the backend, with today's data and the same code that draws it for the frame.
  const content = useMemo(() => JSON.stringify(state.content), [state.content]);
  const wanted = `${work.photo ? 1 : 0}${seen(layout)}${content}`;
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const url = URL.createObjectURL(
          await api.preview((uses.find((u) => u.now) ?? uses[0])?.frame.name, layout, work.photo !== undefined, abort.signal),
        );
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
      setMessage({ text: t("There is no room for that. Remove something first, or make the rows lower."), bad: true });
      return;
    }
    setLayout(r.layout);
    setSelected(r.spot);
    setAdjusting(false);
  };

  const hang = (photo: Pick<Photo, "bitmap" | "source">) => {
    change({ ...current.current, photo: { ...photo, size: pixelsOf(layout), edit: PLAIN } });
    setSelected(undefined);
    setAdjusting(true);
  };
  /** Do something that can fail, and say so if it does. */
  const attempt = async (what: () => Promise<void>) => {
    try {
      await what();
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    }
  };
  const take = (file: File) => attempt(async () => hang(await readPhoto(file)));
  const pick = (id: string) => attempt(async () => hang({ bitmap: await createImageBitmap(await api.photo(id)), source: id }));
  const copyFrom = async (from: Layout) => {
    const { work: theirs, lost } = await open(from);
    change({ layout: { ...fit(theirs.layout), name: layout.name }, photo: theirs.photo });
    setSelected(undefined);
    setAdjusting(false);
    if (lost) setMessage({ text: t("Copied, but the photo could not be loaded."), bad: true });
  };

  /** With an id: over that one. Without: as a new one. */
  const store = async (to: string | undefined, name: string | undefined) => {
    let { photo } = work;
    if (photo && !photo.id) {
      const source = typeof photo.source === "string" ? photo.source : await api.addPhoto(photo.source);
      photo = { ...photo, source, id: await api.addBackground(pack(codesOf(photo)), source, photo.edit, layout) };
    }
    const saved = await api.saveLayout(to, { ...work.layout, name, ...(photo ? { background: photo.id } : {}) });
    return { ...saved, photo };
  };
  const save = async () => {
    setSaving(true);
    setMessage(undefined);
    try {
      const { state, photo } = await store(id, work.layout.name);
      const kept = { layout: work.layout, photo };
      setSaved(kept);
      setWork((w) => (w === work ? kept : w));
      onState(state);
      const now = usesOf(state.frames, id).filter((u) => u.now);
      setMessage({
        text:
          now.length === 1
            ? t("Saved. {frame} shows it at {time}, or right away if you press its button twice.", {
                frame: now[0].frame.label,
                time: now[0].frame.nextWake,
              })
            : `${t("Saved.")} ${whenShown(state.frames, id)}`,
      });
    } catch (e) {
      setMessage({ text: t("Not saved. {why}", { why: (e as Error).message }), bad: true });
    } finally {
      setSaving(false);
    }
  };

  /** What is on the screen, as a layout of its own. This one stays as it is. */
  const duplicate = () =>
    attempt(async () => {
      const names = state.layouts.filter((l) => boardKey(l.layout) === boardKey(layout)).map((l) => layoutName(l).toLowerCase());
      const base = (work.layout.name ?? layoutName(view)).slice(0, 34);
      let n = 2;
      while (names.includes(`${base} ${n}`.toLowerCase())) n++;
      const { state: next, id: added } = await store(undefined, `${base} ${n}`);
      p.onAdded(next, added);
    });
  const drop = () => attempt(async () => p.onRemoved(await api.removeLayout(id)));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${JSON.stringify({ $schema: "./layout.schema.json", ...work.layout }, null, 2)}\n`);
      setMessage({ text: work.photo ? t("Copied. The photo is not part of the file.") : t("Copied.") });
    } catch {
      setMessage({ text: t("The browser did not allow copying."), bad: true });
    }
  };

  const freshOf = ({ type, fresh }: ShelfItem) => suited(fresh, schemas[type], choices);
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
      <Top nav={p.nav} said={message ?? { text: dirty ? t("Not saved yet.") : whenShown(state.frames, id) }}>
        <button type="button" class="quiet" disabled={past.length === 0} onClick={undo}>
          {t("Undo")}
        </button>
        <button type="button" class="quiet" disabled={future.length === 0} onClick={redo}>
          {t("Redo")}
        </button>
        <button type="button" class="save" disabled={!dirty || saving} onClick={save}>
          {saving ? t("Saving…") : t("Save layout")}
        </button>
      </Top>
      <ShelfPanel
        shelf={shelf}
        onHold={(e, item) => hold(e, freshOf(item))}
        onAdd={(item) => place(freshOf(item), { newRow: spot ? spot.row + 1 : work.layout.rows.length })}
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
          choices={choices}
          onContent={onContent}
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
          photos={state.photos}
          presets={state.presets.filter((l) => boardKey(l) === boardKey(layout))}
          others={state.layouts.filter((l) => l.id !== id && boardKey(l.layout) === boardKey(layout))}
          view={view}
          uses={uses}
          onName={(name) => setLayout({ ...work.layout, name }, "name")}
          onDuplicate={duplicate}
          onRemove={drop}
          shelf={shelf}
          adjusting={adjusting}
          onAdjust={setAdjusting}
          onFile={take}
          onPick={pick}
          onPhoto={(photo) => {
            if (!photo) setAdjusting(false);
            change({ ...work, photo }, photo ? "photo" : "");
          }}
          onPage={(c, key) => setLayout(setPage(work.layout, c), key)}
          onInk={(ink) => setLayout(setInk(work.layout, ink))}
          onPreset={(l) => setLayout({ ...fit(bare(l)), name: layout.name })}
          onCopyFrom={copyFrom}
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
