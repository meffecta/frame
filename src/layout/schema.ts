import { z } from "zod";

/**
 * The layout file format. This one definition drives runtime validation,
 * layout.schema.json (`pnpm schema`) and the reference in docs/layout.md.
 *
 * A layout is a stack of rows on the 1200x1600 portrait panel. Each row has a
 * height and one or more widgets side by side.
 */

const accent = z.enum(["black", "red", "blue", "green", "yellow"]);

const span = z
  .number()
  .int()
  .min(1)
  .max(12)
  .default(1)
  .describe("Relative width within the row. Two widgets with span 3 and 2 share the row 60/40.");

const widget = <T extends string, S extends z.ZodRawShape>(type: T, description: string, shape: S) =>
  z
    .object({ type: z.literal(type), span, ...shape })
    .strict()
    .describe(description);

export const widgets = {
  scene: widget(
    "scene",
    "The weather drawn as a flat-colour landscape: blue sky by day, black by night, the sun on its real arc or the moon in its real phase, clouds, rain or snow. Best as a full-width row with bleed.",
    {
      temperature: z.boolean().default(true).describe("Show the current temperature and the 12-hour rain summary on the sky."),
    },
  ),
  date: widget("date", "Weekday and date, week number and name day. Red on Sundays and public holidays, as in a Swedish almanac.", {
    align: z.enum(["left", "center"]).default("left").describe("Where the text sits in its box."),
  }),
  sun: widget("sun", "Sunrise, sunset and hours of daylight, with the change since yesterday.", {
    align: z.enum(["left", "right", "center"]).default("right").describe("Right suits a sun widget next to the date."),
  }),
  weather: widget(
    "weather",
    "Current weather in type. In a box under 320 pixels high: the temperature large and the rain summary under it, to stand next to the date. In a higher one also an icon, today's high and low, and wind.",
    {
      align: z.enum(["left", "center", "right"]).default("center").describe("Where the block sits in its box."),
    },
  ),
  hours: widget(
    "hours",
    "The next 12 hours as a band, blue while the sun is up and black while it is down: temperature every two hours and a bar for each hour with rain or snow. Best as a full-width row with bleed.",
    {
      icons: z.boolean().default(true).describe("Show the weather as an icon above each temperature."),
    },
  ),
  forecast: widget("forecast", "The coming days: weekday, icon, high and low.", {
    days: z.number().int().min(2).max(7).default(4).describe("How many days, starting tomorrow."),
  }),
  people: widget(
    "people",
    "One row per family member with today and tomorrow side by side. Reminders (all-day events, titles starting with '!', notes for a person) are in bold.",
    {},
  ),
  upcoming: widget("upcoming", "The days after tomorrow, one line each.", {
    title: z.string().max(40).optional().describe("Heading. Defaults to 'Kommande' / 'Coming up'."),
    weather: z.boolean().default(true).describe("Show each day's forecast next to the date."),
  }),
  notes: widget("notes", "Notes for everyone, set by agents through the API (notes for one person appear in that person's row instead).", {
    title: z.string().max(40).optional().describe("Heading. Defaults to 'Kom ihåg' / 'Remember'."),
    max: z.number().int().min(1).max(8).default(3).describe("Most notes to show. Fewer are shown if the box is short."),
  }),
  list: widget("list", "A named list kept by agents through the API, for example the shopping list.", {
    list: z
      .string()
      .regex(/^[a-z0-9-]{1,32}$/)
      .default("shopping")
      .describe("Which list to show."),
    title: z.string().max(40).optional().describe("Heading. Defaults to the list's own title."),
  }),
  meals: widget("meals", "The dinner plan for the coming days, set by agents through the API.", {
    title: z.string().max(40).optional().describe("Heading. Defaults to 'Middag' / 'Dinner'."),
    days: z.number().int().min(1).max(7).default(4).describe("How many days to list, starting today."),
  }),
  countdown: widget("countdown", "Days left to the next dated occasion set through the API.", {
    max: z.number().int().min(1).max(4).default(1).describe("How many countdowns: the nearest one large, the rest as lines under it."),
  }),
  electricity: widget("electricity", "Today's electricity spot price per hour, with the cheapest hours in green. Needs ELECTRICITY_AREA.", {
    title: z.string().max(40).optional().describe("Heading. Defaults to 'Elpris' / 'Electricity'."),
  }),
  text: widget("text", "A fixed line of text.", {
    text: z.string().min(1).max(200).describe("What to write."),
    size: z.number().int().min(20).max(200).default(40).describe("Font size in pixels."),
    weight: z
      .union([z.literal(400), z.literal(500), z.literal(600), z.literal(700)])
      .default(500)
      .describe("400 is regular, 700 bold."),
    align: z.enum(["left", "center", "right"]).default("left").describe("Where the text sits in its box."),
    color: accent.default("black").describe("One of the panel's colours."),
  }),
} as const;

export const Widget = z.discriminatedUnion("type", [
  widgets.scene,
  widgets.date,
  widgets.sun,
  widgets.weather,
  widgets.hours,
  widgets.forecast,
  widgets.people,
  widgets.upcoming,
  widgets.notes,
  widgets.list,
  widgets.meals,
  widgets.countdown,
  widgets.electricity,
  widgets.text,
]);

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
    font: z.enum(["Jost", "Inter"]).default("Inter").describe("Jost is geometric, in the Futura tradition. Inter is neutral."),
    accent: accent.default("red").describe("Colour for emphasis, such as the countdown."),
  })
  .strict();

export const Layout = z
  .object({
    $schema: z.string().optional(),
    name: z.string().max(60).optional().describe("A label for humans. Not drawn."),
    theme: Theme.prefault({}),
    margin: z.number().int().min(0).max(160).default(56).describe("Space in pixels at the sides and bottom, and above the first row."),
    gap: z.number().int().min(0).max(120).default(28).describe("Space in pixels between rows and between widgets in a row."),
    rows: z.array(Row).min(1).max(12),
  })
  .strict();

export type LayoutInput = z.input<typeof Layout>;
export type Layout = z.output<typeof Layout>;
export type Theme = z.output<typeof Theme>;
export type WidgetType = keyof typeof widgets;
export type WidgetOptions<T extends WidgetType> = z.output<(typeof widgets)[T]>;
export type AnyWidget = { [T in WidgetType]: WidgetOptions<T> }[WidgetType];

/** Parse and validate a layout. Returns readable problems instead of throwing. */
export function parseLayout(input: unknown): { layout: Layout; problems: [] } | { layout: undefined; problems: string[] } {
  const r = Layout.safeParse(input);
  if (r.success) return { layout: r.data, problems: [] };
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
