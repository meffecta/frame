import { z } from "zod";

/** Options that several widgets have, so that they are called and explained the same everywhere. */

/** "Defaults to 'Shopping'." */
export const heading = (fallback: string) =>
  z.string().max(40).optional().describe(`Heading. Defaults to ${fallback}.`).meta({ title: "Heading" });

export const align = <const A extends "left" | "center" | "right">(allowed: readonly A[], fallback: NoInfer<A>, what = "the text sits") =>
  z
    .enum(allowed)
    .default(fallback as never)
    .describe(`Where ${what} in its box.`)
    .meta({ title: "Alignment" });

/** One of the panel's colours that can be read on white. */
export const colour = z.enum(["red", "blue", "green", "yellow", "black"]);
