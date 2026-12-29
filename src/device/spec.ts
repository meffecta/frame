/**
 * OpenPaper L (13.3", Spectra 6) display contract for the *offline* firmware.
 * Verified against paperlesspaper-firmware-offline @ 9bc585d (2026-11-16).
 * See docs/device.md for the source references behind every value here.
 */

/** Panel raster the firmware passes through untouched (portrait). */
export const WIDTH = 1200;
export const HEIGHT = 1600;

/** How the frame stands. The panel stays portrait: a landscape board is turned on its way out (orientation.ts). */
export const ORIENTATIONS = ["portrait", "landscape"] as const;
export type Orientation = (typeof ORIENTATIONS)[number];
export interface Size {
  width: number;
  height: number;
}
/** The size of a board as it is read. */
export function sizeOf(orientation: Orientation): Size {
  return orientation === "landscape" ? { width: HEIGHT, height: WIDTH } : { width: WIDTH, height: HEIGHT };
}

/**
 * 4-bit pixel values the panel understands. These are written directly into
 * the BMP nibbles: a top-down 4-bit BMP of exactly WIDTH x HEIGHT is copied
 * to flash without dithering and the nibbles go straight to the controller.
 * Value 4 is unused by the panel.
 */
export const Code = {
  black: 0,
  blue: 1,
  green: 2,
  red: 3,
  yellow: 5,
  white: 6,
} as const;
/** The code the panel has no use for. In our own buffers: the background photo shows here. Never sent to the frame. */
export const OPEN = 4;
export type ColorName = keyof typeof Code;
export type PanelCode = (typeof Code)[ColorName];

/**
 * Colours to use in layouts. These are the firmware's "device" RGB values;
 * the quantizer maps rendered pixels to the nearest of these.
 */
export const Color: Record<ColorName, string> = {
  black: "#000000",
  blue: "#0000ff",
  green: "#00ff00",
  red: "#ff0000",
  yellow: "#ffff00",
  white: "#ffffff",
};

export const DEVICE_RGB: Record<ColorName, [number, number, number]> = {
  black: [0, 0, 0],
  blue: [0, 0, 255],
  green: [0, 255, 0],
  red: [255, 0, 0],
  yellow: [255, 255, 0],
  white: [255, 255, 255],
};

/**
 * Approximate on-panel appearance (from the offline firmware web UI's
 * "spectra6Custom" palette). Used only for previews, never sent to the frame.
 */
export const PANEL_RGB: Record<ColorName, [number, number, number]> = {
  black: [0x1f, 0x22, 0x26],
  blue: [0x41, 0x6c, 0xe1],
  green: [0x06, 0x74, 0x06],
  red: [0xea, 0x48, 0x43],
  yellow: [0xdb, 0xd5, 0x29],
  white: [0xd6, 0xd6, 0xd6],
};

export const COLOR_NAMES = Object.keys(Code) as ColorName[];

/** Bounds the firmware accepts for the X-OpenPaper-Sleep-Seconds response header. */
export const SLEEP_MIN_S = 60;
export const SLEEP_MAX_S = 86_400;

/** Firmware limits worth respecting. */
export const MAX_URL_LENGTH = 128;
/** Longest address or password the firmware takes from the settings file. */
export const MAX_SETTING_LENGTH = 128;
/** ETag/Last-Modified validators longer than this are dropped by the firmware. */
export const MAX_VALIDATOR_LENGTH = 128;
