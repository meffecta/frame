import { useState } from "preact/hooks";
import { sizeOf } from "../src/device/spec";
import { place } from "../src/layout/engine";
import type { Layout } from "../src/layout/schema";
import { FONTS } from "../src/render/fonts";
import { type EditorState, photoUrl } from "./api";
import { Choice, Field, Option, Plus, Range, Switch, TextInput } from "./fields";
import type { Photo } from "./images";
import { allows, heights, inkOf, type Spot, type Target } from "./model";
import { PLAIN } from "./photo";
import { hashOf } from "./place";
import { layoutName, type Use } from "./shows";
import type { Choices, Shelf, ShelfItem, Source, WidgetSchema } from "./widgets";

/** The widgets to add: click one, or pull it onto the frame. */
export function ShelfPanel({
  shelf,
  onHold,
  onAdd,
}: {
  shelf: Shelf;
  onHold(e: PointerEvent, item: ShelfItem): void;
  onAdd(item: ShelfItem): void;
}) {
  const items = Object.values(shelf);
  return (
    <section class="shelf" aria-label="Add to the frame">
      <h2>Add</h2>
      <p class="hint">Pull onto the frame, or click.</p>
      {[...new Set(items.map((i) => i.group))].map((group) => (
        <div class="group" key={group}>
          <h3>{group}</h3>
          <ul>
            {items
              .filter((i) => i.group === group)
              .map((i) => (
                <li key={i.type}>
                  <button type="button" onPointerDown={(e) => onHold(e, i)} onClick={() => onAdd(i)}>
                    {i.name}
                    {i.missing ? <small>{i.missing}</small> : null}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** Settings for the chosen widget and the row it is in. */
export function WidgetPanel({
  layout,
  spot,
  item,
  schema,
  choices,
  photo,
  onWidget,
  onRow,
  onMove,
  onRemove,
  onClose,
  onContent,
}: {
  layout: Layout;
  spot: Spot;
  item: ShelfItem;
  schema: WidgetSchema;
  choices: Choices;
  photo: boolean;
  onWidget(change: Record<string, unknown>, key: string): void;
  onRow(change: { height?: number | "fill"; bleed?: boolean; rule?: boolean }): void;
  onMove(t: Target): void;
  onRemove(): void;
  onClose(): void;
  onContent(part: Source): void;
}) {
  const row = layout.rows[spot.row];
  const widget = row.widgets[spot.at];
  const { name, missing } = item;
  const own = Object.entries(schema.properties).filter(([key]) => !["type", "span", "ink", "box"].includes(key));
  const height = heights(layout)[spot.row];
  const moves: [string, Target][] = [
    ["Up", { newRow: row.widgets.length === 1 ? spot.row - 1 : spot.row }],
    ["Down", { newRow: row.widgets.length === 1 ? spot.row + 2 : spot.row + 1 }],
    ["Left", { row: spot.row, at: spot.at - 1 }],
    ["Right", { row: spot.row, at: spot.at + 2 }],
  ];
  const possible = (t: Target) =>
    ("newRow" in t ? t.newRow >= 0 && t.newRow <= layout.rows.length : t.at >= 0 && t.at <= row.widgets.length) && allows(layout, t, spot);
  return (
    <section class="panel chosen" aria-label={name}>
      <header>
        <h2>{name}</h2>
        <button type="button" class="quiet" onClick={onClose}>
          Done
        </button>
      </header>
      <p class="hint">{schema.description}</p>
      {missing ? <p class="note">{missing}</p> : null}
      {own.map(([key, prop]) => (
        <Option
          key={`${widget.type}.${key}`}
          name={key}
          prop={prop}
          choices={choices}
          onContent={onContent}
          value={widget[key]}
          onChange={(v) => onWidget({ [key]: v }, key)}
        />
      ))}
      {widget.ink ? (
        <Choice
          label="Text colour"
          options={["black", "white"] as const}
          value={widget.ink}
          onChange={(ink) => onWidget({ ink }, "ink")}
          swatches
        />
      ) : null}
      {widget.box !== undefined && photo && layout.boxes > 0 ? (
        <Switch
          label="Box behind"
          help="Off: the text stands straight on the photo, with a thin outline."
          value={widget.box}
          onChange={(box) => onWidget({ box }, "box")}
        />
      ) : null}

      <h3>Its row</h3>
      <Switch
        label="Takes up the space that is left"
        help={row.height === "fill" ? `Now ${height} pixels high.` : undefined}
        value={row.height === "fill"}
        onChange={(fill) => onRow({ height: fill ? "fill" : height })}
      />
      {row.height === "fill" ? null : (
        <Range label="Height" value={row.height} min={40} max={sizeOf(layout).height} step={4} onChange={(h) => onRow({ height: h })} />
      )}
      <Switch label="Edge to edge" value={row.bleed} onChange={(bleed) => onRow({ bleed })} />
      <Switch label="Line above" value={row.rule} onChange={(rule) => onRow({ rule })} />

      <h3>Place</h3>
      <div class="buttons">
        {moves.map(([way, t]) => (
          <button type="button" key={way} disabled={!possible(t)} onClick={() => onMove(t)}>
            {way}
          </button>
        ))}
      </div>
      <button type="button" class="remove" disabled={layout.rows.length === 1 && row.widgets.length === 1} onClick={onRemove}>
        Remove from the frame
      </button>
    </section>
  );
}

/** Settings for the whole picture. */
export function PagePanel({
  layout,
  photo,
  photos,
  presets,
  others,
  shelf,
  adjusting,
  onAdjust,
  onFile,
  onPick,
  onPhoto,
  onPage,
  onInk,
  onPreset,
  onCopyFrom,
  onCopy,
  view,
  uses,
  onName,
  onDuplicate,
  onRemove,
}: {
  layout: Layout;
  photo?: Photo;
  /** The ids of those that are kept. */
  photos: string[];
  presets: Layout[];
  /** The other layouts that would fit here. */
  others: EditorState["layouts"];
  shelf: Shelf;
  adjusting: boolean;
  onAdjust(on: boolean): void;
  onFile(f: File): void;
  /** One of the photos that are kept. */
  onPick(id: string): void;
  onPhoto(p: Photo | undefined): void;
  onPage(change: Partial<Pick<Layout, "margin" | "gap" | "theme" | "boxes">>, key: string): void;
  /** The text colour of all widgets. */
  onInk(ink: "black" | "white"): void;
  onPreset(l: Layout): void;
  onCopyFrom(l: Layout): void;
  onCopy(): void;
  /** The layout as it is saved, and where it is shown. */
  view: EditorState["layouts"][number];
  uses: Use[];
  onName(name: string): void;
  onDuplicate(): void;
  onRemove(): void;
}) {
  const [asking, setAsking] = useState(false);
  const tone = (change: Partial<Photo["edit"]>) => photo && onPhoto({ ...photo, id: undefined, edit: { ...photo.edit, ...change } });
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <section class="panel" aria-label="The whole layout">
      <Field label="Name">
        {(id) => (
          <TextInput id={id} autocomplete="off" maxLength={40} value={layout.name ?? ""} placeholder={layoutName(view)} onText={onName} />
        )}
      </Field>
      <h3>Shown by</h3>
      {uses.length > 0 ? (
        <ul class="uses">
          {uses.map(({ frame, when }) => (
            <li key={frame.name}>
              <a href={hashOf({ part: "frames", frame: frame.name })}>{frame.label}</a>
              <small>{when}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p class="hint">No frame yet. Choose it for one under Frames.</p>
      )}

      <h2>Background photo</h2>
      <label class={photo ? "file small" : "file"}>
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) onFile(file);
            e.currentTarget.value = "";
          }}
        />
        <span>
          <Plus />
          {photo ? "Add another photo" : "Add a photo, or drop one on the frame"}
        </span>
      </label>
      {photos.length > 0 ? (
        <ul class="photos">
          {photos.map((id, i) => (
            <li key={id}>
              <button type="button" aria-pressed={photo?.source === id} aria-label={`Photo ${i + 1}`} onClick={() => onPick(id)}>
                <img src={photoUrl(id)} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {photo ? (
        <>
          <button type="button" class={adjusting ? "wide on" : "wide"} aria-pressed={adjusting} onClick={() => onAdjust(!adjusting)}>
            {adjusting ? "Done moving" : "Move the photo"}
          </button>
          <Range
            label="Zoom"
            value={photo.edit.zoom}
            min={1}
            max={4}
            step={0.02}
            show={percent(photo.edit.zoom)}
            onChange={(zoom) => tone({ zoom })}
          />
          <Range
            label="Fade"
            help="A paler photo makes text on it easier to read."
            value={photo.edit.fade}
            min={0}
            max={0.9}
            step={0.02}
            show={percent(photo.edit.fade)}
            onChange={(fade) => tone({ fade })}
          />
          <Range
            label="Contrast"
            value={photo.edit.contrast}
            min={0.5}
            max={2}
            step={0.02}
            show={percent(photo.edit.contrast)}
            onChange={(contrast) => tone({ contrast })}
          />
          <Range
            label="Colour"
            value={photo.edit.colour}
            min={0}
            max={2}
            step={0.02}
            show={percent(photo.edit.colour)}
            onChange={(colour) => tone({ colour })}
          />
          <div class="buttons">
            <button type="button" onClick={() => tone(PLAIN)}>
              Reset
            </button>
            <button type="button" onClick={() => onPhoto(undefined)}>
              Remove photo
            </button>
          </div>
        </>
      ) : (
        <p class="hint">The panel has six colours. The photo is turned into fine dots of them, here in your browser.</p>
      )}

      {photo ? <Backing boxes={layout.boxes} ink={inkOf(layout)} onBoxes={(boxes) => onPage({ boxes }, "boxes")} onInk={onInk} /> : null}

      <h2>Style</h2>
      <Choice
        label="Typeface"
        options={FONTS}
        value={layout.theme.font}
        onChange={(font) => onPage({ theme: { ...layout.theme, font } }, "font")}
      />
      <Choice
        label="Accent"
        options={["red", "blue", "green", "yellow", "black"] as const}
        value={layout.theme.accent}
        onChange={(accent) => onPage({ theme: { ...layout.theme, accent } }, "accent")}
        swatches
      />
      <Range label="Margin" value={layout.margin} min={0} max={160} step={4} onChange={(margin) => onPage({ margin }, "margin")} />
      <Range label="Space between" value={layout.gap} min={0} max={120} step={4} onChange={(gap) => onPage({ gap }, "gap")} />

      <h2>Start from</h2>
      <div class="presets">
        {presets.map((l) => (
          <button type="button" key={l.name} onClick={() => onPreset(l)}>
            <Plan layout={l} shelf={shelf} />
            {l.name}
          </button>
        ))}
      </div>
      {others.length > 0 ? (
        <>
          <h3>Copy another layout</h3>
          <div class="presets">
            {others.map((l) => (
              <button type="button" key={l.id} onClick={() => onCopyFrom(l.layout)}>
                <Plan layout={l.layout} shelf={shelf} />
                {layoutName(l)}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <h2>This layout</h2>
      <button type="button" class="wide" onClick={onDuplicate}>
        <Plus />
        Make another like it
      </button>
      <button type="button" class="wide" onClick={onCopy}>
        Copy as a file
      </button>
      {view.original ? null : asking ? (
        <div class="buttons">
          <button type="button" class="sure" onClick={onRemove}>
            {view.standard ? "Undo all changes for good" : "Remove for good"}
          </button>
          <button type="button" onClick={() => setAsking(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <button type="button" class="remove" disabled={!view.standard && uses.length > 0} onClick={() => setAsking(true)}>
          {view.standard ? "Back to how it came" : "Remove this layout"}
        </button>
      )}
      {!view.standard && uses.length > 0 ? <p class="help">It can be removed when no frame shows it.</p> : null}
    </section>
  );
}

const other = { black: "white", white: "black" } as const;

/** What the text on a photo stands on. */
function Backing({
  boxes,
  ink,
  onBoxes,
  onInk,
}: {
  boxes: number;
  ink: "black" | "white" | undefined;
  onBoxes(percent: number): void;
  onInk(ink: "black" | "white"): void;
}) {
  const kinds = { solid: 100, "see-through": 70, none: 0 };
  const kind = boxes === 100 ? "solid" : boxes === 0 ? "none" : "see-through";
  return (
    <>
      <h2>Behind the text</h2>
      <Choice
        label="Box"
        options={["solid", "see-through", "none"] as const}
        value={kind}
        onChange={(k) => k !== kind && onBoxes(kinds[k])}
      />
      {kind === "see-through" ? (
        <Range
          label="How much it covers"
          help="More makes the text easier to read."
          value={boxes}
          min={10}
          max={95}
          step={5}
          show={`${boxes}%`}
          onChange={onBoxes}
        />
      ) : null}
      {kind === "none" ? (
        <Choice label="Text colour" options={["black", "white"] as const} value={ink} onChange={onInk} swatches />
      ) : (
        <Choice
          label="Box colour"
          options={["white", "black"] as const}
          value={ink && other[ink]}
          onChange={(paper) => onInk(other[paper])}
          swatches
        />
      )}
    </>
  );
}

/** A layout in miniature. */
export function Plan({ layout, shelf }: { layout: Layout; shelf: Shelf }) {
  const { width, height } = sizeOf(layout);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {place(layout).placed.map(({ widget, rect }, i) => (
        <rect key={i} x={rect.x} y={rect.y} width={rect.w} height={rect.h} class={shelf[widget.type].surface} />
      ))}
    </svg>
  );
}
