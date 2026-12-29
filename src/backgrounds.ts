import { z } from "zod";
import { type Board, boardKey, Code, pixelsOf } from "./device/spec";
import { sha256 } from "./hash";
import { getJson, putJson, type Store } from "./store";

/**
 * Background photos. The browser crops the photo and turns it into panel
 * colours (editor/photo.ts); what arrives here is ready to go behind the
 * widgets. The photo itself is kept next to it so the crop can be changed later.
 */

/** Two pixels to a byte, left one high, as in the BMP. Rows are as long as the board is wide, whichever way it stands. */
export function photoBytes(board: Board): number {
  const { width, height } = pixelsOf(board);
  return (width * height) / 2;
}
/** A Durable Object value holds 2 MB. */
export const MAX_SOURCE_BYTES = 1_500_000;
/** Photos kept besides those in use. */
const KEEP = 4;

/** How the photo was cropped and toned. Read back by the editor only. */
export const PhotoEdit = z
  .object({
    zoom: z.number().min(1).max(8),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    fade: z.number().min(0).max(1),
    contrast: z.number().min(0).max(2),
    colour: z.number().min(0).max(2),
  })
  .strict();
export type PhotoEdit = z.infer<typeof PhotoEdit>;

interface Entry {
  id: string;
  /** Which board it was cropped for, by `boardKey`. */
  orientation: string;
  edit: PhotoEdit;
}

const INDEX = "background:index";
const pixelsKey = (id: string) => `background:${id}`;
const sourceKey = (id: string) => `background:${id}:source`;
const VALID = new Set<number>(Object.values(Code));

export class BackgroundError extends Error {}

/** Store a photo and return its id. The oldest ones go, but never one in use. */
export async function saveBackground(
  store: Store,
  { pixels, source, edit, board }: { pixels: Uint8Array; source: Uint8Array; edit: PhotoEdit; board: Board },
  inUse: (string | undefined)[] = [],
): Promise<string> {
  const size = photoBytes(board);
  if (pixels.length !== size) throw new BackgroundError(`Expected ${size} bytes of pixels, got ${pixels.length}`);
  for (const b of pixels) if (!VALID.has(b >> 4) || !VALID.has(b & 0x0f)) throw new BackgroundError("Some pixels are not panel colours");
  if (source.length > MAX_SOURCE_BYTES) throw new BackgroundError(`The photo is larger than ${MAX_SOURCE_BYTES} bytes`);
  if (source[0] !== 0xff || source[1] !== 0xd8) throw new BackgroundError("The photo is not a JPEG");

  const id = await sha256(pixels);
  await store.put(pixelsKey(id), pixels);
  await store.put(sourceKey(id), source);
  const others = ((await getJson<Entry[]>(store, INDEX)) ?? []).filter((e) => e.id !== id);
  const kept = others.filter((e, i) => i < KEEP || inUse.includes(e.id));
  await putJson(store, INDEX, [{ id, orientation: boardKey(board), edit }, ...kept]);
  for (const e of others) {
    if (kept.includes(e)) continue;
    await store.delete(pixelsKey(e.id));
    await store.delete(sourceKey(e.id));
  }
  return id;
}

/** Undefined when there is no such photo, or when it was cropped for another board. */
export async function backgroundPixels(store: Store, id: string, board: Board): Promise<Uint8Array | undefined> {
  if ((await find(store, id))?.orientation !== boardKey(board)) return undefined;
  return (await store.getBytes(pixelsKey(id)))?.value;
}

export async function backgroundSource(store: Store, id: string): Promise<Uint8Array | undefined> {
  return (await store.getBytes(sourceKey(id)))?.value;
}

export async function backgroundEdit(store: Store, id: string): Promise<PhotoEdit | undefined> {
  return (await find(store, id))?.edit;
}

async function find(store: Store, id: string): Promise<Entry | undefined> {
  return (await getJson<Entry[]>(store, INDEX))?.find((e) => e.id === id);
}
