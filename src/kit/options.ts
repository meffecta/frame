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

/** For an option that picks from what is under Content. The editor offers what there is; the layout file has the name. */
export const FROM = "x-from";

/** Whose. Everyone unless some are chosen. */
export const who = (what: string) =>
  z
    .array(z.string().min(1).max(30))
    .max(40)
    .default([])
    .describe(`Only ${what} of these people. Empty: of everyone.`)
    .meta({ title: "Who", [FROM]: "people" });
/** Whether someone is among those chosen by a `who`. */
export const among = (chosen: string[], name: string) =>
  chosen.length === 0 || chosen.some((c) => c.toLocaleLowerCase() === name.toLocaleLowerCase());
