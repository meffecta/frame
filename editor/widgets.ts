import type { ShelfItem } from "../src/editor/http";
import type { AnyWidget } from "../src/layout/schema";
import type { ContentView } from "./api";

export type { ShelfItem };

/** An option of a widget or a setting of a data source, as its JSON Schema describes it. */
export interface Prop {
  type?: string;
  enum?: string[];
  const?: string | number;
  anyOf?: Prop[];
  default?: unknown;
  title?: string;
  description?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  /** It picks from this part of the content (FROM in src/kit/options.ts). */
  "x-from"?: Source;
}

export interface WidgetSchema {
  description: string;
  properties: Record<string, Prop>;
}

/** The options of each widget, dug out of the layout's JSON Schema. */
export function widgetSchemas(schema: object): Record<string, WidgetSchema> {
  // biome-ignore lint/suspicious/noExplicitAny: a JSON Schema document
  const items = (schema as any).properties.rows.items.properties.widgets.items;
  const list = (items.oneOf ?? items.anyOf) as WidgetSchema[];
  return Object.fromEntries(list.map((s) => [String(s.properties.type.const), s]));
}

/** The parts of the content a widget can pick from. */
export type Source = "people" | "countdowns" | "lists" | "networks";
export type Choices = Record<Source, { value: string; label: string }[]>;

export const choicesFrom = ({ settings, countdowns, lists }: ContentView): Choices => ({
  people: settings.people.map(({ name }) => ({ value: name, label: name })),
  countdowns: countdowns.map(({ id, title }) => ({ value: id, label: title })),
  lists: Object.entries(lists).map(([key, { title }]) => ({ value: key, label: title ?? key.charAt(0).toUpperCase() + key.slice(1) })),
  networks: settings.networks.map(({ id, name }) => ({ value: id, label: name })),
});

/** A new widget that shows something there is: what it picks by default may not be under Content here. */
export function suited(widget: AnyWidget, { properties }: WidgetSchema, choices: Choices): AnyWidget {
  const own = Object.entries(properties).flatMap(([key, prop]) => {
    const options = prop["x-from"] && prop.default !== undefined && prop.type === "string" ? choices[prop["x-from"]] : [];
    return options.length > 0 && !options.some((o) => o.value === widget[key]) ? [[key, options[0].value]] : [];
  });
  return own.length > 0 ? { ...widget, ...Object.fromEntries(own) } : widget;
}

/** The widgets by type. Nothing in the editor knows any of them by name. */
export type Shelf = Record<string, ShelfItem>;
export const shelfOf = (items: ShelfItem[]): Shelf => Object.fromEntries(items.map((i) => [i.type, i]));
