import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { sizeOf } from "../src/device/spec";
import { type Placement, place, type Rect } from "../src/layout/engine";
import type { Layout } from "../src/layout/schema";
import { develop, type Photo, sketch } from "./images";
import { allows, resizeColumn, resizeRow, type Spot, type Target } from "./model";
import type { Shelf } from "./widgets";
import { t } from "./words";

/** One box per row: where it starts, how high it is, and its widgets' boxes. */
export function grid(layout: Layout, { placed }: Placement): { y: number; h: number; rects: Rect[] }[] {
  let n = 0;
  return layout.rows.map((r) => {
    const rects = r.widgets.map(() => placed[n++].rect);
    return { y: rects[0].y, h: rects[0].h, rects };
  });
}

/** Where a widget held over this point of the picture would land. */
export function targetAt(layout: Layout, x: number, y: number, from?: Spot): Target | undefined {
  const { width, height } = sizeOf(layout);
  if (x < -80 || x > width + 80 || y < -80 || y > height + 80) return undefined;
  const rows = grid(layout, place(layout));
  let target: Target = { newRow: rows.length };
  for (const [i, r] of rows.entries()) {
    const edge = Math.min(70, r.h * 0.25);
    if (y < r.y + edge) {
      target = { newRow: i };
      break;
    }
    if (y <= r.y + r.h - edge) {
      const at = r.rects.findIndex((b) => x < b.x + b.w / 2);
      target = { row: i, at: at < 0 ? r.rects.length : at };
      break;
    }
  }
  return allows(layout, target, from) ? target : undefined;
}

/** The line that shows where it lands. */
function landing(layout: Layout, target: Target): Rect {
  const { width, height } = sizeOf(layout);
  const rows = grid(layout, place(layout));
  if ("newRow" in target) {
    const next = rows[target.newRow];
    const before = rows[target.newRow - 1];
    const y = !before ? next.y / 2 : !next ? before.y + before.h + layout.gap / 2 : (before.y + before.h + next.y) / 2;
    return { x: 24, y: Math.min(height - 10, Math.max(4, y - 4)), w: width - 48, h: 8 };
  }
  const { y, h, rects } = rows[target.row];
  const next = rects[target.at];
  const before = rects[target.at - 1];
  const x = !before ? next.x - 14 : !next ? before.x + before.w + 14 : (before.x + before.w + next.x) / 2;
  return { x: Math.min(width - 12, Math.max(4, x - 4)), y, w: 8, h };
}

interface Props {
  layout: Layout;
  shelf: Shelf;
  photo?: Photo;
  /** The drawn board, transparent where the photo shows. */
  board?: string;
  busy: boolean;
  selected?: Spot;
  target?: Target;
  moving?: Spot;
  adjusting: boolean;
  onSelect(spot: Spot | undefined): void;
  onHold(e: PointerEvent, spot: Spot): void;
  /** A change under way (`done` false) or finished. */
  onLayout(layout: Layout, done: boolean): void;
  onPhoto(photo: Photo): void;
  onRemove(spot: Spot): void;
  picture: { current: HTMLDivElement | null };
}

export function Picture(p: Props) {
  const { layout, photo, selected, shelf } = p;
  const { width } = sizeOf(layout);
  const [scale, setScale] = useState(0.4);
  useLayoutEffect(() => {
    const el = p.picture.current!;
    const measure = () => setScale(el.clientWidth / width);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const placement = place(layout);
  const rows = grid(layout, placement);
  const css = (r: Rect) => ({
    left: `${r.x * scale}px`,
    top: `${r.y * scale}px`,
    width: `${r.w * scale}px`,
    height: `${r.h * scale}px`,
  });

  /** Follow the pointer from here until it lets go, telling how far it has come in picture pixels. */
  const pull = (e: PointerEvent, step: (dx: number, dy: number) => Layout) => {
    e.preventDefault();
    const { clientX, clientY } = e;
    let last = layout;
    const onMove = (m: PointerEvent) => {
      last = step((m.clientX - clientX) / scale, (m.clientY - clientY) / scale);
      p.onLayout(last, false);
    };
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      p.onLayout(last, true);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };
  const nudge = (e: KeyboardEvent, keys: [string, string], step: (by: number) => Layout) => {
    const by = e.key === keys[0] ? -1 : e.key === keys[1] ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    p.onLayout(step(by), true);
  };

  return (
    <div class={`frame ${layout.orientation}`}>
      <div class="mat">
        <div class="picture" ref={p.picture}>
          {photo ? <PhotoLayer photo={photo} /> : null}
          {p.board ? <img class="board" src={p.board} alt={t("The board as the frame will show it")} draggable={false} /> : null}
          {p.busy ? <div class="busy">{t("Drawing…")}</div> : null}
          {p.adjusting && photo ? (
            <Pan photo={photo} scale={(scale * width) / photo.size.width} onPhoto={p.onPhoto} />
          ) : (
            <div class="handles">
              {layout.rows.map((row, r) =>
                row.widgets.map((w, at) => {
                  const on = selected?.row === r && selected.at === at;
                  const held = p.moving?.row === r && p.moving.at === at;
                  return (
                    <button
                      type="button"
                      key={`${r}.${at}`}
                      class={`widget${on ? " on" : ""}${held ? " held" : ""}`}
                      style={css(rows[r].rects[at])}
                      aria-pressed={on}
                      aria-label={shelf[w.type].name}
                      onPointerDown={(e) => p.onHold(e, { row: r, at })}
                      onClick={() => p.onSelect({ row: r, at })}
                      onKeyDown={(e) => {
                        if (e.key === "Delete" || e.key === "Backspace") p.onRemove({ row: r, at });
                      }}
                    >
                      <span class="tag">{shelf[w.type].name}</span>
                    </button>
                  );
                }),
              )}
              {rows.slice(0, -1).map((r, i) => {
                const gap = Math.max(26, layout.gap);
                const middle = r.y + r.h + layout.gap / 2;
                return (
                  // biome-ignore lint/a11y/useSemanticElements: a line to pull, which <hr> is not
                  <div
                    class="line across"
                    key={`row${i}`}
                    role="separator"
                    tabIndex={0}
                    aria-orientation="horizontal"
                    aria-valuenow={r.h}
                    aria-label={t("Height of row {n}. Use the up and down arrows.", { n: i + 1 })}
                    style={css({ x: 0, y: middle - gap / 2, w: width, h: gap })}
                    onPointerDown={(e) => pull(e, (_dx, dy) => resizeRow(layout, i, dy))}
                    onKeyDown={(e) => nudge(e, ["ArrowUp", "ArrowDown"], (by) => resizeRow(layout, i, by * 8))}
                  />
                );
              })}
              {layout.rows.map((row, r) =>
                row.widgets.slice(0, -1).map((_, at) => {
                  const b = rows[r].rects[at];
                  const gap = Math.max(26, layout.gap);
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: a line to pull, which <hr> is not
                    <div
                      class="line down"
                      key={`col${r}.${at}`}
                      role="separator"
                      tabIndex={0}
                      aria-orientation="vertical"
                      aria-valuenow={b.w}
                      aria-label={t("Width of {widget}. Use the left and right arrows.", { widget: shelf[row.widgets[at].type].name })}
                      style={css({ x: b.x + b.w + layout.gap / 2 - gap / 2, y: b.y, w: gap, h: b.h })}
                      onPointerDown={(e) => pull(e, (dx) => resizeColumn(layout, { row: r, at }, dx))}
                      onKeyDown={(e) => nudge(e, ["ArrowLeft", "ArrowRight"], (by) => resizeColumn(layout, { row: r, at }, by * 110))}
                    />
                  );
                }),
              )}
              {p.target ? <div class="landing" style={css(landing(layout, p.target))} /> : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PhotoLayer({ photo }: { photo: Photo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // Turning the photo into dots takes a moment, so wait until it lies still.
    sketch(ref.current!, photo);
    const timer = setTimeout(() => develop(ref.current!, photo), 220);
    return () => clearTimeout(timer);
  }, [photo]);
  return <canvas class="photo" ref={ref} width={photo.size.width} height={photo.size.height} />;
}

/** Move the photo by pulling it, or with the arrow keys. `scale`: how large one of its pixels is on the screen. */
function Pan({ photo, scale, onPhoto }: { photo: Photo; scale: number; onPhoto(p: Photo): void }) {
  const by = (dx: number, dy: number, from: Photo) => {
    const { bitmap, edit, size } = from;
    const grown = Math.max(size.width / bitmap.width, size.height / bitmap.height) * edit.zoom;
    const spare = [bitmap.width * grown - size.width, bitmap.height * grown - size.height];
    const shift = (at: number, d: number, room: number) => (room < 1 ? at : Math.min(1, Math.max(0, at - d / room)));
    onPhoto({ bitmap, size, source: from.source, edit: { ...edit, x: shift(edit.x, dx, spare[0]), y: shift(edit.y, dy, spare[1]) } });
  };
  return (
    <button
      type="button"
      class="pan"
      aria-label={t("Move the photo. Pull it, or use the arrow keys.")}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const { clientX, clientY } = e;
        el.onpointermove = (m) => by((m.clientX - clientX) / scale, (m.clientY - clientY) / scale, photo);
        el.onpointerup = el.onpointercancel = () => {
          el.onpointermove = null;
        };
      }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[e.key];
        if (!step) return;
        e.preventDefault();
        by(step[0], step[1], photo);
      }}
    >
      <span>{t("Pull the photo to move it")}</span>
    </button>
  );
}
