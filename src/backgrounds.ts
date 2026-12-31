import { z } from "zod";
import { type Board, boardKey, Code, pixelsOf } from "./device/spec";
import { sha256 } from "./hash";
import { getJson, putJson, type Store } from "./store";
import { msg, Told } from "./told";

/**
 * Photos, and the backgrounds made from them. A photo belongs to no frame. A
 * background is a photo cropped and turned into panel colours for one kind of
 * board, which the browser does (editor/photo.ts); what arrives here is ready
 * to go behind the widgets.
 */

/** Two pixels to a byte, left one high, as in the BMP. Rows are as long as the board is wide, whichever way it stands. */
export function photoBytes(board: Board): number {
  const { width, height } = pixelsOf(board);
  return (width * height) / 2;
}
/** A Durable Object value holds 2 MB. */
export const MAX_SOURCE_BYTES = 1_500_000;
export const MAX_PHOTOS = 40;
/** Backgrounds kept besides those in use. The photos they were made from stay until they are removed. */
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

interface Background {
  id: string;
  /** The photo it was made from. */
  photo: string;
  /** Which board it was cropped for, by `boardKey`. */
  board: string;
  edit: PhotoEdit;
}

const PHOTOS = "photo:index";
const photoKey = (id: string) => `photo:${id}`;
const BACKGROUNDS = "background:made";
const pixelsKey = (id: string) => `background:${id}`;
const VALID = new Set<number>(Object.values(Code));

export class BackgroundError extends Told {}

/** The ids of all photos, the newest first. */
export const photos = async (store: Store): Promise<string[]> => (await getJson<string[]>(store, PHOTOS)) ?? [];
const backgrounds = async (store: Store): Promise<Background[]> => (await getJson<Background[]>(store, BACKGROUNDS)) ?? [];

/** Keep a photo and return its id. The same one twice is kept once. */
export async function savePhoto(store: Store, source: Uint8Array): Promise<string> {
  if (source.length > MAX_SOURCE_BYTES) throw new BackgroundError(`The photo is larger than ${MAX_SOURCE_BYTES} bytes`);
  if (source[0] !== 0xff || source[1] !== 0xd8) throw new BackgroundError("The photo is not a JPEG");
  const id = await sha256(source);
  const all = await photos(store);
  if (all.includes(id)) return id;
  if (all.length >= MAX_PHOTOS)
    throw new BackgroundError(msg("There are {max} photos already. Remove one under Content first", { max: MAX_PHOTOS }));
  await store.put(photoKey(id), source);
  await putJson(store, PHOTOS, [id, ...all]);
  return id;
}

export async function photoSource(store: Store, id: string): Promise<Uint8Array | undefined> {
  return (await store.getBytes(photoKey(id)))?.value;
}

/** Remove a photo, unless a background in use was made from it. */
export async function removePhoto(store: Store, id: string, inUse: (string | undefined)[]): Promise<void> {
  const all = await photos(store);
  if (!all.includes(id)) throw new BackgroundError(msg("No such photo"));
  const made = await backgrounds(store);
  if (made.some((b) => b.photo === id && inUse.includes(b.id))) {
    throw new BackgroundError(msg("The photo is on a frame. Take it away there first"));
  }
  await putJson(
    store,
    PHOTOS,
    all.filter((p) => p !== id),
  );
  await store.delete(photoKey(id));
  await keepOnly(
    store,
    made,
    made.filter((b) => b.photo !== id),
  );
}

async function keepOnly(store: Store, all: Background[], kept: Background[]): Promise<void> {
  await putJson(store, BACKGROUNDS, kept);
  for (const b of all) if (!kept.some((k) => k.id === b.id)) await store.delete(pixelsKey(b.id));
}

/** Store a background made from a photo and return its id. The oldest ones go, but never one in use. */
export async function saveBackground(
  store: Store,
  { pixels, photo, edit, board }: { pixels: Uint8Array; photo: string; edit: PhotoEdit; board: Board },
  inUse: (string | undefined)[] = [],
): Promise<string> {
  const size = photoBytes(board);
  if (pixels.length !== size) throw new BackgroundError(`Expected ${size} bytes of pixels, got ${pixels.length}`);
  for (const b of pixels) if (!VALID.has(b >> 4) || !VALID.has(b & 0x0f)) throw new BackgroundError("Some pixels are not panel colours");
  if (!(await photos(store)).includes(photo)) throw new BackgroundError(msg("No such photo"));

  const id = await sha256(pixels);
  await store.put(pixelsKey(id), pixels);
  const others = (await backgrounds(store)).filter((b) => b.id !== id);
  const kept = others.filter((b, i) => i < KEEP || inUse.includes(b.id));
  await keepOnly(store, others, [{ id, photo, board: boardKey(board), edit }, ...kept]);
  return id;
}

/** The ids of all backgrounds that are kept. */
export const backgroundIds = async (store: Store): Promise<string[]> => (await backgrounds(store)).map((b) => b.id);

/** Undefined when there is no such background, or when it was made for another board. */
export async function backgroundPixels(store: Store, id: string, board: Board): Promise<Uint8Array | undefined> {
  if ((await find(store, id))?.board !== boardKey(board)) return undefined;
  return (await store.getBytes(pixelsKey(id)))?.value;
}

/** What a background was made from, and how. */
export async function backgroundOrigin(store: Store, id: string): Promise<{ photo: string; edit: PhotoEdit } | undefined> {
  const found = await find(store, id);
  return found && { photo: found.photo, edit: found.edit };
}

async function find(store: Store, id: string): Promise<Background | undefined> {
  return (await backgrounds(store)).find((b) => b.id === id);
}
