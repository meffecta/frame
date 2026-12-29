import type { PhotoEdit } from "../src/backgrounds";
import { COLOR_NAMES, Code, PANEL_RGB } from "../src/device/spec";

export type { PhotoEdit };
export const PLAIN: PhotoEdit = { zoom: 1, x: 0.5, y: 0.5, fade: 0, contrast: 1.1, colour: 1.3 };

/** The part of a photo that covers a `w` by `h` picture, in the photo's own pixels. */
export function crop(photo: { width: number; height: number }, w: number, h: number, { zoom, x, y }: PhotoEdit) {
  const scale = Math.max(w / photo.width, h / photo.height) * zoom;
  const sw = w / scale;
  const sh = h / scale;
  return { sx: (photo.width - sw) * x, sy: (photo.height - sh) * y, sw, sh };
}

const PALETTE = COLOR_NAMES.map((n) => ({ code: Code[n] as number, rgb: PANEL_RGB[n] }));
const DARK = PANEL_RGB.black;
const LIGHT = PANEL_RGB.white;

/**
 * Turn RGBA into the panel's six colours. The mix of dots stands for the
 * colours in between (Floyd-Steinberg). It works with how the pigments really
 * look, not with pure red, green and blue: the paper is a light grey and the
 * black a dark one, so the photo is first fitted between those two.
 */
export function dither(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, edit: PhotoEdit): Uint8Array {
  const out = new Uint8Array(width * height);
  // Two rows of what earlier pixels could not show, with a spare pixel at each end.
  let error = new Float32Array((width + 2) * 3);
  let below = new Float32Array((width + 2) * 3);
  const px = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    const right = y % 2 === 0; // to and fro, so that the dots don't line up
    const step = right ? 1 : -1;
    for (let n = 0, x = right ? 0 : width - 1; n < width; n++, x += step) {
      const i = (y * width + x) * 4;
      const e = (x + 1) * 3;
      const grey = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      for (let c = 0; c < 3; c++) {
        let v = grey + (rgba[i + c] - grey) * edit.colour;
        v = 128 + (v - 128) * edit.contrast;
        v += (255 - v) * edit.fade;
        v = Math.min(255, Math.max(0, v));
        px[c] = DARK[c] + (v / 255) * (LIGHT[c] - DARK[c]) + error[e + c];
      }
      let best = PALETTE[0];
      let least = Number.POSITIVE_INFINITY;
      for (const p of PALETTE) {
        const r = px[0] - p.rgb[0];
        const g = px[1] - p.rgb[1];
        const b = px[2] - p.rgb[2];
        const d = 2 * r * r + 4 * g * g + 3 * b * b;
        if (d < least) {
          least = d;
          best = p;
        }
      }
      out[y * width + x] = best.code;
      for (let c = 0; c < 3; c++) {
        // Colours the panel cannot mix would pile up error and smear.
        const rest = Math.min(96, Math.max(-96, px[c] - best.rgb[c])) / 16;
        error[e + 3 * step + c] += rest * 7;
        below[e - 3 * step + c] += rest * 3;
        below[e + c] += rest * 5;
        below[e + 3 * step + c] += rest;
      }
    }
    [error, below] = [below, error];
    below.fill(0);
  }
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
  for (const { code, rgb } of PALETTE) colour[code] = rgb;
  for (let p = 0, i = 0; p < codes.length; p++, i += 4) {
    const [r, g, b] = colour[codes[p]];
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  }
}
