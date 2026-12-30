/** Everything a widget or a data source is made with. See docs/extending.md. */
export { z } from "zod";
export { Color, type ColorName } from "../device/spec";
export { addDays, isoWeek, localDateKey, localParts, startOfLocalDay } from "../time";
export { align, among, colour, FROM, heading, who } from "./options";
export { defineSource, type SourceContext } from "./source";
export * from "./ui";
export { defineWidget } from "./widget";
