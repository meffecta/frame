import type { ShelfItem } from "../src/editor/http";

export type { ShelfItem };

/** An option of a widget, as the layout's JSON Schema describes it. */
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
  /** Of a list: what each entry has, by name. */
  items?: { properties?: Record<string, Prop> };
  maxItems?: number;
}

/** An entry of a list as it is being filled in. */
export type Entry = Record<string, string>;

/** The entries of a list that have everything they need. The others wait in the form. */
export function complete(entries: Entry[], fields: Record<string, Prop>): Entry[] {
  return entries.filter((e) => Object.keys(fields).every((key) => e[key]?.trim()));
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

/** The widgets by type. Nothing in the editor knows any of them by name. */
export type Shelf = Record<string, ShelfItem>;
export const shelfOf = (items: ShelfItem[]): Shelf => Object.fromEntries(items.map((i) => [i.type, i]));
