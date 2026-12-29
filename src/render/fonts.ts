/** The typefaces a board can be set in. The files are listed in src/worker/assets.ts and scripts/node-assets.ts. */
export const FONTS = ["Inter", "Jost", "Bitter"] as const;
export type FontName = (typeof FONTS)[number];

/**
 * How much of a widget's tightening large type gets in each typeface. Inter is
 * spaced for small text and needs all of it. Jost and Bitter are drawn close
 * already, and Jost has next to nothing beside its "°".
 */
export const TIGHTENING: Record<FontName, number> = { Inter: 1, Jost: 0.2, Bitter: 0.2 };

/** The room beside a "°" that a large temperature at the right edge takes back, as a share of its size. */
export const DEGREE_ROOM: Record<FontName, number> = { Inter: 0, Jost: 0, Bitter: 0.045 };
