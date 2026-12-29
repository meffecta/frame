import type { PhotoEdit } from "../src/backgrounds";
import { diffuse, PIGMENTS } from "../src/device/diffuse";
import { PANEL_RGB } from "../src/device/spec";

export type { PhotoEdit };
export const PLAIN: PhotoEdit = { zoom: 1, x: 0.5, y: 0.5, fade: 0, contrast: 1.1, colour: 1.3 };

/** The part of a photo that covers a `w` by `h` picture, in the photo's own pixels. */
export function crop(photo: { width: number; height: number }, w: number, h: number, { zoom, x, y }: PhotoEdit) {
  const scale = Math.max(w / photo.width, h / photo.height) * zoom;
  const sw = w / scale;
  const sh = h / scale;
  return { sx: (photo.width - sw) * x, sy: (photo.height - sh) * y, sw, sh };
}

const DARK = PANEL_RGB.black;
const LIGHT = PANEL_RGB.white;

/**
 * Turn RGBA into the panel's six colours. The paper is a light grey and the
 * black a dark one, so the photo is first fitted between those two.
 */
export function dither(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, edit: PhotoEdit): Uint8Array {
  const out = new Uint8Array(width * height);
  diffuse(out, { width, height }, (p, rgb) => {
    const i = p * 4;
    const grey = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    for (let c = 0; c < 3; c++) {
      let v = grey + (rgba[i + c] - grey) * edit.colour;
      v = 128 + (v - 128) * edit.contrast;
      v += (255 - v) * edit.fade;
      v = Math.min(255, Math.max(0, v));
      rgb[c] = DARK[c] + (v / 255) * (LIGHT[c] - DARK[c]);
    }
    return true;
  });
  return out;
}

/** Two pixels to a byte, left one high: what the backend stores. */
export function pack(codes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(codes.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = (codes[2 * i] << 4) | codes[2 * i + 1];
  return out;
}

/** The codes as they look on the panel. */
export function paint(codes: Uint8Array, rgba: Uint8ClampedArray): void {
  const colour: number[][] = [];
  for (const { code, rgb } of PIGMENTS) colour[code] = rgb;
  for (let p = 0, i = 0; p < codes.length; p++, i += 4) {
    const [r, g, b] = colour[codes[p]];
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  }
}
