import type { ComponentChildren, InputHTMLAttributes } from "preact";
import { useId, useRef } from "preact/hooks";
import { Color } from "../src/device/spec";
import type { Choices, Prop, Source } from "./widgets";
import { t, tell } from "./words";

export function Field({ label, help, children }: { label: string; help?: string; children: (id: string) => ComponentChildren }) {
  const id = useId();
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {children(id)}
      {help ? <p class="help">{help}</p> : null}
    </div>
  );
}

/** On the buttons that clear or remove. */
export const Cross = () => (
  <svg class="cross" viewBox="0 0 10 10" aria-hidden="true">
    <path d="m1 1 8 8M9 1 1 9" />
  </svg>
);

/** Before the words on everything that adds something. */
export const Plus = () => (
  <span class="plus" aria-hidden="true">
    +
  </span>
);

type Plain = "id" | "value" | "maxLength" | "placeholder" | "autocomplete" | "autocapitalize" | "spellcheck" | "aria-label";
interface TextProps extends Pick<InputHTMLAttributes, Plain> {
  /** The input is there to be marked as invalid. */
  onText(text: string, input: HTMLInputElement): void;
}
/** A line of text, with a button that clears it. */
export function TextInput({ onText, placeholder, ...others }: TextProps) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    input.current!.value = "";
    input.current!.focus();
    onText("", input.current!);
  };
  // The style sheet hides the button while the placeholder shows, so there always is one.
  // The keyboard and screen readers have their own ways to clear a field.
  return (
    <span class="text">
      <input
        {...others}
        ref={input}
        type="text"
        placeholder={placeholder || " "}
        onInput={(e) => onText(e.currentTarget.value, e.currentTarget)}
      />
      <button type="button" class="clear" title={t("Clear")} tabIndex={-1} aria-hidden="true" onClick={clear}>
        <Cross />
      </button>
    </span>
  );
}

export function Switch({ label, help, value, onChange }: { label: string; help?: string; value: boolean; onChange(v: boolean): void }) {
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

export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  name: nameOf = worded,
  swatches,
}: {
  label: string;
  options: readonly T[];
  /** Undefined: none of them. */
  value: T | undefined;
  onChange(v: T): void;
  name?(o: T): string;
  swatches?: boolean;
}) {
  const name = useId();
  return (
    <fieldset class="field choice">
      <legend>{label}</legend>
      <div class={swatches ? "swatches" : "segments"}>
        {options.map((o) => (
          <label key={o} title={swatches ? nameOf(o) : undefined}>
            <input type="radio" name={name} checked={o === value} onChange={() => onChange(o)} aria-label={nameOf(o)} />
            {swatches ? <i class={o} /> : <span>{nameOf(o)}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A few to be ticked, next to each other. Says which came first when `counted`. */
export function Chips<T extends string | number>(p: {
  label: string;
  options: { value: T; name: string }[];
  value: T[];
  counted?: boolean;
  onChange(v: T[]): void;
}) {
  return (
    <fieldset class="chips">
      <legend>{p.label}</legend>
      {p.options.map(({ value, name }) => {
        const at = p.value.indexOf(value);
        return (
          <label key={value}>
            <input
              type="checkbox"
              checked={at >= 0}
              onChange={() => p.onChange(at >= 0 ? p.value.filter((v) => v !== value) : [...p.value, value])}
            />
            <span>
              {name}
              {p.counted && at >= 0 && p.value.length > 1 ? <b>{at + 1}</b> : null}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function Range({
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

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** One of the values an option can have: "left" is said as "Left". */
const worded = (value: string) => tell(capital(value));
const isColours = (values: string[]) => values.every((v) => v in Color);

/** Some of the people, or none of them ticked for all. */
function Several({ label, help, options, value, onChange }: PickProps & { value: string[]; onChange(v: string[]): void }) {
  return (
    <fieldset class="field several">
      <legend>{label}</legend>
      {withOwn(options, value).map((o) => (
        <label class="switch" key={o.value}>
          <input
            type="checkbox"
            checked={value.includes(o.value)}
            onChange={(e) => onChange(e.currentTarget.checked ? [...value, o.value] : value.filter((v) => v !== o.value))}
          />
          <span>{o.label}</span>
        </label>
      ))}
      {help ? <p class="help">{help}</p> : null}
    </fieldset>
  );
}

function One({ label, help, options, value, none, onChange }: PickProps & { value?: string; none?: string; onChange(v?: string): void }) {
  return (
    <Field label={label} help={help}>
      {(id) => (
        <select id={id} value={value ?? ""} onChange={(e) => onChange(e.currentTarget.value || undefined)}>
          {none ? <option value="">{none}</option> : null}
          {withOwn(options, value ? [value] : []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

interface PickProps {
  label: string;
  help?: string;
  options: Choices[Source];
}
/** What is chosen is always there to be seen, also when it is no longer under Content. */
const withOwn = (options: PickProps["options"], chosen: string[]) => [
  ...options,
  ...chosen
    .filter((v) => !options.some((o) => o.value === v))
    .map((v) => ({ value: v, label: t("{name} (not under Content)", { name: capital(v) }) })),
];

interface OptionProps {
  name: string;
  prop: Prop;
  value: unknown;
  onChange(v: unknown): void;
  /** What there is under Content, for an option that picks from it. */
  choices?: Choices;
  /** To go and change what there is. */
  onContent?(part: Source): void;
}

/** The right kind of field for an option, from its schema. */
export function Option({ name, prop, value, onChange, choices, onContent }: OptionProps) {
  const label = prop.title ?? worded(name);
  const from = prop["x-from"];
  if (from && choices) {
    const common = { label, help: prop.description, options: choices[from] };
    return (
      <>
        {prop.type === "array" ? (
          <Several {...common} value={(value as string[] | undefined) ?? []} onChange={onChange} />
        ) : (
          <One
            {...common}
            value={value as string | undefined}
            none={prop.default === undefined ? t("Not chosen") : undefined}
            onChange={onChange}
          />
        )}
        {onContent ? (
          <button type="button" class="link" onClick={() => onContent(from)}>
            {t("Change under Content")}
          </button>
        ) : null}
      </>
    );
  }
  if (prop.type === "boolean") return <Switch label={label} help={prop.description} value={value === true} onChange={onChange} />;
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
        <TextInput
          id={id}
          value={String(value ?? "")}
          maxLength={prop.maxLength}
          onText={(text, input) => {
            const ok = text ? !prop.pattern || new RegExp(prop.pattern).test(text) : prop.default === undefined && !prop.minLength;
            input.setAttribute("aria-invalid", String(!ok));
            if (ok) onChange(text || undefined);
          }}
        />
      )}
    </Field>
  );
}
