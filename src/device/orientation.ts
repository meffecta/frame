import { type Board, type Orientation, PANELS, pixelsOf } from "./spec";

/**
 * The frame says with every request which side it stands on (0-3). The
 * firmware turns the picture half a turn by itself for sides 2 and 3, and
 * never a quarter turn. So 1 and 3 get the same upright picture, 0 and 2 the
 * same wide one, and the quarter turn is made here. See docs/device.md.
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
 * Whether a landscape board has to be turned over. The firmware does not say
 * which long side is up on side 0; if a landscape board hangs upside down,
 * this is the line to change.
 */
const LANDSCAPE_OVER: boolean = false;

/** From landscape to a portrait raster: the left side of the raster is the top of the board. */
function toPortrait(codes: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(codes.length);
  for (let y = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++, p++) out[(width - 1 - x) * height + y] = codes[p];
  return out;
}

/** The other way round. */
function toLandscape(codes: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(codes.length);
  for (let y = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++, p++) out[x * height + (height - 1 - y)] = codes[p];
  return out;
}

const over = (codes: Uint8Array, { orientation }: Board) =>
  LANDSCAPE_OVER && orientation === "landscape" ? codes.slice().reverse() : codes;

/** Panel codes for a board as it is read, in the order the panel takes them. */
export function toPanel(codes: Uint8Array, board: Board): Uint8Array {
  const { raster } = PANELS[board.frame];
  const { width, height } = pixelsOf(board);
  const right = over(codes, board);
  if (board.orientation === raster) return right;
  return raster === "portrait" ? toPortrait(right, width, height) : toLandscape(right, width, height);
}

/** The other way round: what is on the panel, as it is read. */
export function fromPanel(codes: Uint8Array, board: Board): Uint8Array {
  const { raster } = PANELS[board.frame];
  if (board.orientation === raster) return over(codes, board);
  const { width, height } = pixelsOf({ ...board, orientation: raster });
  return over(raster === "portrait" ? toLandscape(codes, width, height) : toPortrait(codes, width, height), board);
}
