import { COLOR_NAMES, Code, DEVICE_RGB } from "./spec";

const PALETTE = COLOR_NAMES.map((n) => ({ code: Code[n], rgb: DEVICE_RGB[n] }));

/** Below this chroma (max-min channel) a pixel is treated as grey. */
const NEUTRAL_CHROMA = 48;
/** Luma threshold for greys: lower → black. Slightly above 50% fattens text a touch, which reads better on e-ink. */
const NEUTRAL_LUMA_THRESHOLD = 150;

/**
 * Map RGBA pixels (e.g. resvg output) to panel codes without dithering.
 * Layouts are drawn in flat palette colours, so only anti-aliased edges need
 * deciding. Greys snap to black/white by luma (plain nearest-colour would send
 * mid-grey text edges to blue/red/green); everything else goes to the nearest
 * device colour. Transparent pixels count as white.
 */
export function quantize(rgba: Uint8Array, pixelCount = rgba.length / 4): Uint8Array {
  const out = new Uint8Array(pixelCount);
  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    const a = rgba[i + 3] / 255;
    const r = rgba[i] * a + 255 * (1 - a);
    const g = rgba[i + 1] * a + 255 * (1 - a);
    const b = rgba[i + 2] * a + 255 * (1 - a);
    out[p] = nearest(r, g, b);
  }
  return out;
}

export function nearest(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < NEUTRAL_CHROMA) {
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    return luma < NEUTRAL_LUMA_THRESHOLD ? Code.black : Code.white;
  }
  let best: number = Code.white;
  let bestD = Number.POSITIVE_INFINITY;
  for (const { code, rgb } of PALETTE) {
    const dr = r - rgb[0];
    const dg = g - rgb[1];
    const db = b - rgb[2];
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db; // cheap perceptual weighting
    if (d < bestD) {
      bestD = d;
      best = code;
    }
  }
  return best;
}
