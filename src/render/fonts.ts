/** The typefaces a board can be set in. The files are listed in src/worker/assets.ts and scripts/node-assets.ts. */
export const FONTS = ["Inter", "Jost"] as const;
export type FontName = (typeof FONTS)[number];

/**
 * How much of a widget's tightening large type gets in each typeface. Inter is
 * spaced for small text and needs all of it. Jost is drawn close already, with
 * next to nothing beside its "°".
 */
export const TIGHTENING: Record<FontName, number> = { Inter: 1, Jost: 0.2 };
