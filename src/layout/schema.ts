import { z } from "zod";
import { FRAMES } from "../device/spec";
import { colour } from "../kit/options";
import { FONTS } from "../render/fonts";
import { widgets as registered } from "../widgets/index";

/**
 * The layout file format. This one definition drives runtime validation,
 * layout.schema.json (`pnpm schema`) and the reference in docs/layout.md.
 *
 * A layout is a stack of rows on a board of 1200x1600 pixels, or 600x1000 on
 * the OpenPaper 7, and the other way round when the frame is on its side. Each
 * row has a height and one or more widgets side by side. What the widgets are
 * is in src/widgets/.
 */

/** The options of each widget, by its type. */
export const widgets: Record<WidgetType, z.ZodObject> = Object.fromEntries(registered.map((w) => [w.type, w.schema]));

export const Widget = z.discriminatedUnion("type", registered.map((w) => w.schema) as [z.ZodObject, ...z.ZodObject[]]);

export const Row = z
  .object({
    height: z
      .union([z.number().int().min(20).max(1600), z.literal("fill")])
      .describe('Height in pixels, or "fill" to share what is left over with other fill rows.'),
    bleed: z.boolean().default(false).describe("Run edge to edge, ignoring the side margins (and the top margin on the first row)."),
    rule: z.boolean().default(false).describe("Draw a thin line above the row."),
    widgets: z.array(Widget).min(1).max(6),
  })
  .strict();

export const Theme = z
  .object({
    font: z
      .enum(FONTS)
      .default("Inter")
      .describe("Inter is neutral. Jost is geometric, in the Futura tradition. Bitter has sturdy serifs."),
    accent: colour.default("red").describe("Colour for emphasis, such as the countdown."),
  })
  .strict();

export const Layout = z
  .object({
    $schema: z.string().optional(),
    name: z.string().max(60).optional().describe("A label for humans. Not drawn."),
    frame: z
      .enum(FRAMES)
      .default("L")
      .describe("Which frame it is made for: the 13.3 inch OpenPaper L, or the 7.3 inch OpenPaper 7. They do not share layouts."),
    orientation: z
      .enum(["portrait", "landscape"])
      .default("portrait")
      .describe(
        "How the frame stands when it shows this layout: portrait is 1200 x 1600 pixels on the L and 600 x 1000 on the 7, landscape 1600 x 1200 and 1000 x 600.",
      ),
    theme: Theme.prefault({}),
    background: z
      .string()
      .regex(/^[0-9a-f]{24}$/)
      .optional()
      .describe("Id of a background photo uploaded in the editor. Leave it as it is, or remove it to take the photo away."),
    boxes: z
      .number()
      .int()
      .min(0)
      .max(100)
      .default(100)
      .describe("On a background photo: how much of it the boxes behind the widgets hide, in percent. 100 is solid, 0 is no boxes."),
    margin: z.number().int().min(0).max(160).default(56).describe("Space in pixels at the sides and bottom, and above the first row."),
    gap: z.number().int().min(0).max(120).default(28).describe("Space in pixels between rows and between widgets in a row."),
    rows: z.array(Row).min(1).max(12),
  })
  .strict();

export type LayoutInput = z.input<typeof Layout>;
/** A widget in a layout. What else it can have is up to the widget. */
export interface AnyWidget {
  type: WidgetType;
  span: number;
  ink?: "black" | "white";
  box?: boolean;
  [option: string]: unknown;
}
export type Row = Omit<z.output<typeof Row>, "widgets"> & { widgets: AnyWidget[] };
export type Layout = Omit<z.output<typeof Layout>, "rows"> & { rows: Row[] };
export type Theme = z.output<typeof Theme>;
export type WidgetType = string;

/** Parse and validate a layout. Returns readable problems instead of throwing. */
export function parseLayout(input: unknown): { layout: Layout; problems: [] } | { layout: undefined; problems: string[] } {
  const r = Layout.safeParse(input);
  if (r.success) return { layout: r.data as Layout, problems: [] };
  return {
    layout: undefined,
    problems: r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "layout"}: ${i.message}`),
  };
}

export function layoutJsonSchema(): object {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Frame layout",
    ...z.toJSONSchema(Layout, { io: "input" }),
  };
}
