import { HEIGHT, WIDTH } from "./spec";

const HEADER_SIZE = 14 + 40 + 16 * 4; // file header + BITMAPINFOHEADER + 16-entry colour table

/**
 * Encode panel codes (one byte per pixel, row-major, top row first) as the
 * 4-bit top-down BMP the firmware treats as "already dithered" and shows as-is.
 * Mirrors buildBmp() in the firmware web UI. High nibble = left pixel.
 */
export function encodeBmp4(codes: Uint8Array, width = WIDTH, height = HEIGHT): Uint8Array {
  if (codes.length !== width * height) throw new Error(`expected ${width * height} pixels, got ${codes.length}`);
  if (width % 8 !== 0) throw new Error("width must be a multiple of 8 so rows need no padding");
  const rowBytes = width / 2;
  const dataSize = rowBytes * height;
  const out = new Uint8Array(HEADER_SIZE + dataSize);
  const v = new DataView(out.buffer);

  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  v.setUint32(2, out.length, true);
  v.setUint32(10, HEADER_SIZE, true); // pixel data offset

  v.setUint32(14, 40, true); // BITMAPINFOHEADER
  v.setInt32(18, width, true);
  v.setInt32(22, -height, true); // negative = top-down (required for pass-through)
  v.setUint16(26, 1, true); // planes
  v.setUint16(28, 4, true); // bits per pixel
  v.setUint32(30, 0, true); // BI_RGB, uncompressed
  v.setUint32(34, dataSize, true);
  v.setInt32(38, 2835, true);
  v.setInt32(42, 2835, true);
  v.setUint32(46, 16, true);
  v.setUint32(50, 16, true);

  // Colour table (BGRA) so desktop viewers show something sensible.
  // The firmware ignores it on the pass-through path.
  const table: Record<number, [number, number, number]> = {
    1: [0, 0, 255],
    2: [0, 255, 0],
    3: [255, 0, 0],
    5: [255, 255, 0],
    6: [255, 255, 255],
  };
  for (let i = 0; i < 16; i++) {
    const [r, g, b] = table[i] ?? [0, 0, 0];
    out[54 + i * 4] = b;
    out[54 + i * 4 + 1] = g;
    out[54 + i * 4 + 2] = r;
  }

  let o = HEADER_SIZE;
  for (let i = 0; i < codes.length; i += 2) {
    out[o++] = ((codes[i] & 0x0f) << 4) | (codes[i + 1] & 0x0f);
  }
  return out;
}

/** Inverse of encodeBmp4 for our own files (used to build previews from the stored frame). */
export function decodeBmp4(bmp: Uint8Array): { codes: Uint8Array; width: number; height: number } {
  const v = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
  if (bmp[0] !== 0x42 || bmp[1] !== 0x4d || v.getUint16(28, true) !== 4) throw new Error("not a 4-bit BMP");
  const offset = v.getUint32(10, true);
  const width = v.getInt32(18, true);
  const rawHeight = v.getInt32(22, true);
  const height = Math.abs(rawHeight);
  const rowBytes = Math.ceil((width * 4) / 32) * 4;
  const codes = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const srcRow = rawHeight < 0 ? y : height - 1 - y;
    for (let x = 0; x < width; x++) {
      const byte = bmp[offset + srcRow * rowBytes + (x >> 1)];
      codes[y * width + x] = x & 1 ? byte & 0x0f : byte >> 4;
    }
  }
  return { codes, width, height };
}
