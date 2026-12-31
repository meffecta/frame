import type { Size } from "../src/device/spec";
import { crop, dither, type PhotoEdit, paint } from "./photo";
import { t } from "./words";

/** A photo and how it is cropped and toned, for a board of a certain size. Never changed in place, so undo can go back to an earlier one. */
export interface Photo {
  bitmap: ImageBitmap;
  /** The photo it is made from: the id it is kept under, or the file when it is not kept yet. */
  source: string | Blob;
  edit: PhotoEdit;
  size: Size;
  /** The backend has it, cropped and toned like this, under this id. */
  id?: string;
}

const LONGEST = 2400;
const MAX_BYTES = 1_400_000;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error(t("This browser cannot draw pictures"));
  return { c, ctx };
}

/** Read a photo from the computer and make it small enough to keep. */
export async function readPhoto(file: Blob): Promise<{ bitmap: ImageBitmap; source: Blob }> {
  let full: ImageBitmap;
  try {
    full = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(t("This browser cannot read that file. Save the photo as JPEG or PNG and try again."));
  }
  const scale = Math.min(1, LONGEST / Math.max(full.width, full.height));
  const { c, ctx } = canvas(Math.round(full.width * scale), Math.round(full.height * scale));
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(full, 0, 0, c.width, c.height);
  full.close();
  for (const quality of [0.88, 0.75, 0.6, 0.4]) {
    const source = await new Promise<Blob | null>((done) => c.toBlob(done, "image/jpeg", quality));
    if (source && source.size <= MAX_BYTES) return { bitmap: await createImageBitmap(source), source };
  }
  throw new Error(t("The photo is too detailed to store. Try a smaller one."));
}

function draw(ctx: CanvasRenderingContext2D, { bitmap, edit, size: { width, height } }: Photo) {
  const { sx, sy, sw, sh } = crop(bitmap, width, height, edit);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
}

const done = new WeakMap<Photo, Uint8Array>();

/** The photo in panel colours. */
export function codesOf(photo: Photo): Uint8Array {
  let codes = done.get(photo);
  if (!codes) {
    const { width, height } = photo.size;
    const { ctx } = canvas(width, height);
    draw(ctx, photo);
    codes = dither(ctx.getImageData(0, 0, width, height).data, width, height, photo.edit);
    done.set(photo, codes);
  }
  return codes;
}

/** A quick look while the photo is being moved about. */
export function sketch(target: HTMLCanvasElement, photo: Photo) {
  const ctx = target.getContext("2d")!;
  const { fade, contrast, colour } = photo.edit;
  ctx.filter = `saturate(${colour}) contrast(${contrast})`;
  draw(ctx, photo);
  ctx.filter = "none";
  ctx.fillStyle = `rgba(255,255,255,${fade})`;
  ctx.fillRect(0, 0, photo.size.width, photo.size.height);
}

/** The photo as the panel will show it. */
export function develop(target: HTMLCanvasElement, photo: Photo) {
  const ctx = target.getContext("2d")!;
  const image = ctx.createImageData(photo.size.width, photo.size.height);
  paint(codesOf(photo), image.data);
  ctx.putImageData(image, 0, 0);
}
