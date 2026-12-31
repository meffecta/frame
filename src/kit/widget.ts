import { z } from "zod";
import type { Config } from "../config";
import type { Rect } from "../layout/engine";
import type { RenderContext } from "../render/context";
import type { Strings } from "../render/i18n";
import type { SourceRequest } from "./source";
import type { WordTable } from "./words";

/**
 * A widget: everything there is to know about it, in one place. The layout's
 * schema, the reference in docs/layout.md, the editor's shelf and forms, what
 * is fetched and the tests all come from here. See docs/extending.md.
 */

/** Headings on the editor's shelf, in this order. */
export const GROUPS = ["Day and weather", "Family", "Home", "Other"] as const;

export type Surface = "paper" | "sheet" | "filled" | "clear";

type Requests = Record<string, SourceRequest>;
type DataOf<R> = R extends SourceRequest<infer T> ? T : never;

export interface WidgetProps<O, N, U, W> {
  options: O;
  /** From `needs`: always there. From `uses`: undefined when it could not be had. */
  data: { [K in keyof N]: DataOf<N[K]> } & { [K in keyof U]?: DataOf<U[K]> };
  /** The box to draw in, in pixels. Nothing outside it shows. */
  rect: Rect;
  ctx: RenderContext;
  /** The board's words and the widget's own. */
  t: Strings & W;
}

export interface WidgetSpec<S extends z.ZodRawShape, N, U, W> {
  /** What a layout file calls it. */
  type: string;
  /** What the editor calls it. */
  name: string;
  group: (typeof GROUPS)[number];
  /** One or two sentences, for the reference, the editor and agents. */
  description: string;
  /** Its settings in a layout file. Give each one a description, and a default if it can have one. */
  options?: S;
  /** Sources it cannot do without. When one has nothing to give, the box says so and `render` is not called. */
  needs?(options: z.output<z.ZodObject<S>>): N;
  /** Sources it can do without. */
  uses?(options: z.output<z.ZodObject<S>>): U;
  /** What has to be set before it can show anything, said as "set the place". */
  requires?(config: Config): string | undefined;
  /** Shows what is written under Content, by hand or by agents. */
  agents?: boolean;
  /**
   * "paper" (the usual): black on white. White text, and standing on a photo, are taken care of.
   * "sheet": black on solid white always, also on a photo, for what a camera is to read.
   * "filled": paints its whole box itself. "clear": draws nothing.
   */
  surface?: Surface;
  /** The row it gets when it is added in the editor. */
  row: { height: number; bleed?: boolean };
  /** Options it gets when it is added, besides the defaults. */
  sample?: Partial<z.input<z.ZodObject<S>>>;
  words?: WordTable<W>;
  render(props: WidgetProps<z.output<z.ZodObject<S>>, N, U, W>): unknown;
}

/** A widget with its own types left behind, as the rest of the code sees it. */
export interface Widget {
  type: string;
  name: string;
  group: (typeof GROUPS)[number];
  description: string;
  schema: z.ZodObject;
  surface: Surface;
  row: { height: number; bleed: boolean };
  sample: Record<string, unknown>;
  agents: boolean;
  requires(config: Config): string | undefined;
  needs(options: unknown): Requests;
  uses(options: unknown): Requests;
  words?: WordTable<object>;
  // biome-ignore lint/suspicious/noExplicitAny: each widget knows its own
  render(props: any): unknown;
}

const span = z
  .number()
  .int()
  .min(1)
  .max(12)
  .default(1)
  .describe("Relative width within the row. Two widgets with span 3 and 2 share the row 60/40.");

/** For the widgets that are text on paper. The others fill their box themselves. */
const onPaper = {
  ink: z
    .enum(["black", "white"])
    .default("black")
    .describe("Colour of the text. White is for a black box, or for standing on a dark photo without one."),
  box: z
    .boolean()
    .default(true)
    .describe("On a background photo: a box behind the widget. Without it the text stands on the photo with a thin outline."),
};
/** Options every widget of its kind has. Described once in docs/layout.md rather than for each widget. */
export const COMMON_OPTIONS = ["type", "span", ...Object.keys(onPaper)];

export function defineWidget<
  S extends z.ZodRawShape = Record<never, never>,
  N extends Requests = Record<never, never>,
  U extends Requests = Record<never, never>,
  W = Record<never, never>,
>(spec: WidgetSpec<S, N, U, W>): Widget {
  const surface = spec.surface ?? "paper";
  return {
    type: spec.type,
    name: spec.name,
    group: spec.group,
    description: spec.description,
    schema: z
      .object({ type: z.literal(spec.type), ...spec.options, span, ...(surface === "paper" ? onPaper : {}) })
      .strict()
      .describe(spec.description),
    surface,
    row: { height: spec.row.height, bleed: spec.row.bleed ?? false },
    sample: { type: spec.type, ...spec.sample },
    agents: spec.agents ?? false,
    requires: (config) => spec.requires?.(config),
    needs: (options) => spec.needs?.(options as never) ?? {},
    uses: (options) => spec.uses?.(options as never) ?? {},
    words: spec.words as WordTable<object> | undefined,
    render: spec.render,
  };
}
