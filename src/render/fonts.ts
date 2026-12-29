/** The typefaces a board can be set in. The files are listed in src/worker/assets.ts and scripts/node-assets.ts. */
export const FONTS = ["Inter", "Jost"] as const;
export type FontName = (typeof FONTS)[number];
