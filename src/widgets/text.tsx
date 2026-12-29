import { align, Color, colour, defineWidget, z } from "../kit";

/** A fixed line of text. */
export const text = defineWidget({
  type: "text",
  name: "Text",
  group: "Other",
  description: "A fixed line of text.",
  options: {
    text: z.string().min(1).max(200).describe("What to write."),
    size: z.number().int().min(20).max(200).default(40).describe("Font size in pixels."),
    weight: z
      .union([z.literal(400), z.literal(500), z.literal(600), z.literal(700)])
      .default(500)
      .describe("400 is regular, 700 bold."),
    align: align(["left", "center", "right"], "left"),
    color: colour.default("black").describe("Paints the text. Black follows the text colour.").meta({ title: "Accent" }),
  },
  row: { height: 80 },
  sample: { text: "Your text" },
  render({ options }) {
    const justify = options.align === "center" ? "center" : options.align === "right" ? "flex-end" : "flex-start";
    return (
      <div style={{ display: "flex", flexGrow: 1, alignItems: "center", justifyContent: justify }}>
        <div style={{ fontSize: options.size, fontWeight: options.weight, color: Color[options.color] }}>{options.text}</div>
      </div>
    );
  },
});
