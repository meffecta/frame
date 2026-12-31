/**
 * Display contract of the paperlesspaper frames for the *offline* firmware.
 * Verified against paperlesspaper-firmware-offline @ 9bc585d (2026-11-16).
 * See docs/device.md for the source references behind every value here.
 */

export const ORIENTATIONS = ["portrait", "landscape"] as const;
export type Orientation = (typeof ORIENTATIONS)[number];
/**
 * The ways a frame can stand. Turned over it has a board of the same size, but
 * it can be another one: turn the frame upside down to see something else.
 */
export const WAYS = ["portrait", "portrait-over", "landscape", "landscape-over"] as const;
export type Way = (typeof WAYS)[number];
export const orientationOf = (way: Way): Orientation => (way.startsWith("portrait") ? "portrait" : "landscape");

export interface Size {
  width: number;
  height: number;
}

/** The frames there are, by what a layout file calls them. */
export const FRAMES = ["L", "7"] as const;
export type FrameModel = (typeof FRAMES)[number];

interface Panel {
  name: string;
  /** What the firmware calls it, in X-OpenPaper-Display. */
  display: string;
  /** Pixels when it stands upright. */
  pixels: Size;
  /** The way the firmware takes the image. A board the other way is turned on its way out (orientation.ts). */
  raster: Orientation;
  /**
   * Panel pixels to a layout pixel. Widgets are made for the L. On a smaller
   * panel everything is drawn smaller, so that the same widgets fit and text
   * is about as high in millimetres.
   */
  scale: number;
}

export const PANELS: Record<FrameModel, Panel> = {
  L: { name: "OpenPaper L", display: "epd13", pixels: { width: 1200, height: 1600 }, raster: "portrait", scale: 1 },
  "7": { name: "OpenPaper 7", display: "epd7", pixels: { width: 480, height: 800 }, raster: "landscape", scale: 0.8 },
};

/** What a layout is made for: a frame, and how it stands. */
export interface Board {
  frame: FrameModel;
  orientation: Orientation;
}
export const BOARDS: readonly Board[] = FRAMES.flatMap((frame) => ORIENTATIONS.map((orientation) => ({ frame, orientation })));
/** The name a board's own layout and photo are kept under. */
export const boardKey = ({ frame, orientation }: Board): string => (frame === "L" ? orientation : `${frame}-${orientation}`);

/** The size of a board in panel pixels, as it is read. */
export function pixelsOf({ frame, orientation }: Board): Size {
  const { width, height } = PANELS[frame].pixels;
  return orientation === "landscape" ? { width: height, height: width } : { width, height };
}
/** The size of a board in layout pixels, which is what layouts and widgets count in. */
export function sizeOf(board: Board): Size {
  const { width, height } = pixelsOf(board);
  const { scale } = PANELS[board.frame];
  return { width: Math.round(width / scale), height: Math.round(height / scale) };
}

/**
 * 4-bit pixel values the panel understands. These are written directly into
 * the BMP nibbles: a top-down 4-bit BMP of exactly the panel's size is copied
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
/** Also only in our own buffers: a see-through box, where the photo shows through white or black paper. */
export const VEIL = { white: 7, black: 8 } as const;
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
