import { HEIGHT, type Orientation, WIDTH } from "./spec";

/**
 * The frame says with every request which side it stands on (0-3). The
 * firmware turns the picture half a turn by itself for sides 2 and 3, and
 * never a quarter turn. So 1 and 3 get the same upright picture, and 0 and 2
 * get the same picture turned a quarter here. See docs/device.md.
 *
 * Undefined: the sensor gave no reading.
 */
export function orientationOf(side: number | undefined): Orientation | undefined {
  if (side === 0 || side === 2) return "landscape";
  if (side === 1 || side === 3) return "portrait";
  return undefined;
}

/**
 * The image's ETag for a frame on this side. The firmware turns the picture
 * half a turn when it draws it, and does not draw when the ETag is the one it
 * has. So the same image needs another ETag once the frame has been turned
 * over, or it would hang upside down until something on the board changes.
 */
export function etagFor(etag: string, side: number | undefined): string {
  return side === 2 || side === 3 ? etag.replace(/"$/, '-over"') : etag;
}

/**
 * Which long side of the portrait panel is up on side 0. If a landscape board
 * hangs upside down, this is the line to change.
 */
const UP: "left" | "right" = "left";

/** Where a pixel of a landscape board goes on the panel. */
function onPanel(x: number, y: number): number {
  return UP === "left" ? (HEIGHT - 1 - x) * WIDTH + y : x * WIDTH + (WIDTH - 1 - y);
}

/** Panel codes for a board as it is read, in the order the panel takes them. */
export function toPanel(codes: Uint8Array, orientation: Orientation): Uint8Array {
  if (orientation === "portrait") return codes;
  const out = new Uint8Array(codes.length);
  for (let y = 0, p = 0; y < WIDTH; y++) for (let x = 0; x < HEIGHT; x++, p++) out[onPanel(x, y)] = codes[p];
  return out;
}

/** The other way round: what is on the panel, as it is read. */
export function fromPanel(codes: Uint8Array, orientation: Orientation): Uint8Array {
  if (orientation === "portrait") return codes;
  const out = new Uint8Array(codes.length);
  for (let y = 0, p = 0; y < WIDTH; y++) for (let x = 0; x < HEIGHT; x++, p++) out[p] = codes[onPanel(x, y)];
  return out;
}
