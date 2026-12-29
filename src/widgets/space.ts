import { defineWidget } from "../kit";

/** Nothing at all. */
export const space = defineWidget({
  type: "space",
  name: "Empty space",
  group: "Other",
  description: "Nothing. Leaves room, which is where a background photo shows.",
  surface: "clear",
  row: { height: 400, bleed: true },
  render: () => null,
});
