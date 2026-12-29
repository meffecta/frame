import { COLOR_NAMES, Code, DEVICE_RGB, OPEN, PANEL_RGB, VEIL } from "./spec";

export type PreviewStyle = "panel" | "device";

/**
 * Encode panel codes as an indexed PNG for previews in a browser.
 * "panel" approximates how the e-paper looks; "device" shows pure palette colours.
 * OPEN pixels are transparent, and VEIL pixels hide `cover` percent of what is behind them.
 */
export async function encodePreviewPng(
  codes: Uint8Array,
  width: number,
  height: number,
  style: PreviewStyle = "panel",
  cover = 100,
): Promise<Uint8Array> {
  const rgbFor = style === "panel" ? PANEL_RGB : DEVICE_RGB;
  const plte = new Uint8Array(16 * 3);
  for (const name of COLOR_NAMES) plte.set(rgbFor[name], Code[name] * 3);
  const alpha = new Uint8Array(16).fill(255);
  alpha[OPEN] = 0;
  for (const paper of ["white", "black"] as const) {
    plte.set(rgbFor[paper], VEIL[paper] * 3);
    alpha[VEIL[paper]] = Math.round(cover * 2.55);
  }

  // 4-bit indexed scanlines, filter byte 0 per row.
  const rowBytes = Math.ceil(width / 2);
  const raw = new Uint8Array(new ArrayBuffer((rowBytes + 1) * height));
  for (let y = 0; y < height; y++) {
    const o = y * (rowBytes + 1);
    for (let x = 0; x < width; x += 2) {
      const i = y * width + x;
      raw[o + 1 + (x >> 1)] = (codes[i] << 4) | (x + 1 < width ? codes[i + 1] : 0);
    }
  }

  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = 4; // bit depth
  ihdr[9] = 3; // colour type: indexed

  const idat = await deflate(raw);
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("PLTE", plte),
    chunk("tRNS", alpha),
    chunk("IDAT", idat),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  // "deflate" is zlib-wrapped, which is what PNG IDAT expects.
  const stream = new Response(data).body!.pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
