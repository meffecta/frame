import { COLOR_NAMES, Code, PANEL_RGB, type Size } from "./spec";

/** The panel's colours as they really look. */
export const PIGMENTS = COLOR_NAMES.map((n) => ({ code: Code[n] as number, rgb: PANEL_RGB[n] }));

/**
 * Stand in for the colours the panel does not have with a mix of dots
 * (Floyd-Steinberg), measured by how the pigments really look. `tone` writes
 * the colour wanted at a pixel into `rgb`, or answers false to leave the pixel
 * as it is. The codes go into `out`.
 */
export function diffuse(out: Uint8Array, { width, height }: Size, tone: (p: number, rgb: number[]) => boolean): void {
  // Two rows of what earlier pixels could not show, with a spare pixel at each end.
  let error = new Float32Array((width + 2) * 3);
  let below = new Float32Array((width + 2) * 3);
  const px = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    const right = y % 2 === 0; // to and fro, so that the dots don't line up
    const step = right ? 1 : -1;
    for (let n = 0, x = right ? 0 : width - 1; n < width; n++, x += step) {
      const p = y * width + x;
      if (!tone(p, px)) continue;
      const e = (x + 1) * 3;
      for (let c = 0; c < 3; c++) px[c] += error[e + c];
      let best = PIGMENTS[0];
      let least = Number.POSITIVE_INFINITY;
      for (const pigment of PIGMENTS) {
        const r = px[0] - pigment.rgb[0];
        const g = px[1] - pigment.rgb[1];
        const b = px[2] - pigment.rgb[2];
        const d = 2 * r * r + 4 * g * g + 3 * b * b;
        if (d < least) {
          least = d;
          best = pigment;
        }
      }
      out[p] = best.code;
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
}
