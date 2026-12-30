import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import { Color, sizeOf } from "../src/device/spec";
import { place } from "../src/layout/engine";
import type { Layout } from "../src/layout/schema";
import { FONTS } from "../src/render/fonts";
import type { Photo } from "./images";
import { allows, heights, inkOf, type Spot, type Target } from "./model";
import { PLAIN } from "./photo";
import { complete, type Entry, type Prop, type Shelf, type ShelfItem, type WidgetSchema } from "./widgets";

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

function Field({ label, help, children }: { label: string; help?: string; children: (id: string) => ComponentChildren }) {
  const id = useId();
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {children(id)}
      {help ? <p class="help">{help}</p> : null}
    </div>
  );
}

function Switch({ label, help, value, onChange }: { label: string; help?: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <div class="field">
      <label class="switch">
        <input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} />
        <span>{label}</span>
      </label>
      {help ? <p class="help">{help}</p> : null}
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  swatches,
}: {
  label: string;
  options: readonly T[];
  /** Undefined: none of them. */
  value: T | undefined;
  onChange(v: T): void;
  swatches?: boolean;
}) {
  const name = useId();
  return (
    <fieldset class="field choice">
      <legend>{label}</legend>
      <div class={swatches ? "swatches" : "segments"}>
        {options.map((o) => (
          <label key={o} title={swatches ? capital(o) : undefined}>
            <input type="radio" name={name} checked={o === value} onChange={() => onChange(o)} aria-label={capital(o)} />
            {swatches ? <i class={o} /> : <span>{capital(o)}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Range({
  label,
  help,
  value,
  min,
  max,
  step,
  show,
  onChange,
}: {
  label: string;
  help?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show?: string;
  onChange(v: number): void;
}) {
  return (
    <Field label={label} help={help}>
      {(id) => (
        <div class="range">
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            onInput={(e) => onChange(Number(e.currentTarget.value))}
          />
          <output for={id}>{show ?? value}</output>
        </div>
      )}
    </Field>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isColours = (values: string[]) => values.every((v) => v in Color);

/** A list with a line for each entry. An entry goes on the frame when all of it is filled in. */
function Entries({
  label,
  help,
  prop,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  prop: Prop;
  value: Entry[];
  onChange(v: Entry[]): void;
}) {
  const fields = prop.items!.properties!;
  const [entries, setEntries] = useState(value);
  // Changed from elsewhere, by undo for one: what is on the frame counts.
  const shown = JSON.stringify(complete(entries, fields)) === JSON.stringify(value) ? entries : value;
  const change = (next: Entry[]) => {
    setEntries(next);
    const done = complete(next, fields);
    if (JSON.stringify(done) !== JSON.stringify(value)) onChange(done);
  };
  const empty = Object.fromEntries(Object.keys(fields).map((key) => [key, ""]));
  return (
    <fieldset class="field entries">
      <legend>{label}</legend>
      {shown.map((entry, i) => (
        <div class="entry" key={i}>
          {Object.entries(fields).map(([key, field]) => {
            const own = {
              "aria-label": `${field.title ?? capital(key)}, ${i + 1}`,
              value: entry[key],
              onInput: (e: { currentTarget: HTMLInputElement }) => {
                const text = e.currentTarget.value;
                change(shown.map((x, j) => (j === i ? { ...x, [key]: text } : x)));
              },
            };
            return field.format === "date" ? (
              <input key={key} type="date" max="9999-12-31" title={field.title} {...own} />
            ) : (
              <input key={key} type="text" maxLength={field.maxLength} placeholder={field.title} {...own} />
            );
          })}
          <button
            type="button"
            aria-label={`Remove ${Object.values(entry)[0] || `line ${i + 1}`}`}
            onClick={() => change(shown.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" class="more" disabled={shown.length >= (prop.maxItems ?? 100)} onClick={() => change([...shown, empty])}>
        Add
      </button>
      {help ? <p class="help">{help}</p> : null}
    </fieldset>
  );
}

function Option({ name, prop, value, onChange }: { name: string; prop: Prop; value: unknown; onChange(v: unknown): void }) {
  const label = prop.title ?? capital(name);
  if (prop.type === "boolean") return <Switch label={label} help={prop.description} value={value === true} onChange={onChange} />;
  if (prop.items?.properties)
    return <Entries label={label} help={prop.description} prop={prop} value={(value as Entry[] | undefined) ?? []} onChange={onChange} />;
  if (prop.enum)
    return <Choice label={label} options={prop.enum} value={String(value)} onChange={onChange} swatches={isColours(prop.enum)} />;
  if (prop.anyOf) {
    return (
      <Field label={label} help={prop.description}>
        {(id) => (
          <select id={id} value={String(value)} onChange={(e) => onChange(Number(e.currentTarget.value))}>
            {prop.anyOf!.map((o) => (
              <option key={o.const} value={o.const}>
                {o.const}
              </option>
            ))}
          </select>
        )}
      </Field>
    );
  }
  if (prop.type === "integer") {
    return (
      <Range
        label={label}
        help={prop.description}
        value={Number(value)}
        min={prop.minimum!}
        max={prop.maximum!}
        step={1}
        onChange={onChange}
      />
    );
  }
  if (prop.format === "date") {
    return (
      <Field label={label} help={prop.description}>
        {(id) => (
          <input
            id={id}
            type="date"
            max="9999-12-31"
            value={String(value ?? "")}
            onInput={(e) => onChange(e.currentTarget.value || undefined)}
          />
        )}
      </Field>
    );
  }
  return (
    <Field label={label} help={prop.description}>
      {(id) => (
        <input
          id={id}
          type="text"
          value={String(value ?? "")}
          maxLength={prop.maxLength}
          onInput={(e) => {
            const text = e.currentTarget.value;
            const ok = text ? !prop.pattern || new RegExp(prop.pattern).test(text) : prop.default === undefined && !prop.minLength;
            e.currentTarget.setAttribute("aria-invalid", String(!ok));
            if (ok) onChange(text || undefined);
          }}
        />
      )}
    </Field>
  );
}

/** Settings for the chosen widget and the row it is in. */
export function WidgetPanel({
  layout,
  spot,
  item,
  schema,
  photo,
  onWidget,
  onRow,
  onMove,
  onRemove,
  onClose,
}: {
  layout: Layout;
  spot: Spot;
  item: ShelfItem;
  schema: WidgetSchema;
  photo: boolean;
  onWidget(change: Record<string, unknown>, key: string): void;
  onRow(change: { height?: number | "fill"; bleed?: boolean; rule?: boolean }): void;
  onMove(t: Target): void;
  onRemove(): void;
  onClose(): void;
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
        <Option key={`${widget.type}.${key}`} name={key} prop={prop} value={widget[key]} onChange={(v) => onWidget({ [key]: v }, key)} />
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
  presets,
  shelf,
  adjusting,
  onAdjust,
  onFile,
  onPhoto,
  onPage,
  onInk,
  onPreset,
  onCopy,
}: {
  layout: Layout;
  photo?: Photo;
  presets: Layout[];
  shelf: Shelf;
  adjusting: boolean;
  onAdjust(on: boolean): void;
  onFile(f: File): void;
  onPhoto(p: Photo | undefined): void;
  onPage(change: Partial<Pick<Layout, "margin" | "gap" | "theme" | "boxes">>, key: string): void;
  /** The text colour of all widgets. */
  onInk(ink: "black" | "white"): void;
  onPreset(l: Layout): void;
  onCopy(): void;
}) {
  const tone = (change: Partial<Photo["edit"]>) => photo && onPhoto({ ...photo, id: undefined, edit: { ...photo.edit, ...change } });
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <section class="panel" aria-label="The whole frame">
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
        {photo ? "Choose another photo" : "Choose a photo, or drop one on the frame"}
      </label>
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
      <button type="button" class="wide" onClick={onCopy}>
        Copy as a file
      </button>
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
function Plan({ layout, shelf }: { layout: Layout; shelf: Shelf }) {
  const { width, height } = sizeOf(layout);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {place(layout).placed.map(({ widget, rect }, i) => (
        <rect key={i} x={rect.x} y={rect.y} width={rect.w} height={rect.h} class={shelf[widget.type].surface} />
      ))}
    </svg>
  );
}
