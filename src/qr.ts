/**
 * Texts as QR codes (ISO/IEC 18004): bytes in UTF-8, in the smallest size that
 * holds them, readable with 15 percent of the code damaged (level M). Up to
 * size 20, which is 666 bytes.
 */
export interface QrCode {
  /** Modules on each side, without the empty edge that has to be around it: `QUIET` modules wide. */
  size: number;
  /** Row by row, 1 for black. */
  dark: Uint8Array;
}
export const QUIET = 4;

/** For each size, at level M: check bytes in each block, and how many blocks there are. */
const CHECK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

export function qrCode(text: string): QrCode {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= CHECK.length && bytes.length > room(version)) version++;
  if (version > CHECK.length) throw new Error("too long for a QR code");

  const size = 17 + 4 * version;
  const drawn = patterns(version, size);
  place(drawn, size, withChecks(dataFor(bytes, version), version));
  // Of the eight ways to turn some of the modules over, the one that is easiest to read.
  let best: Uint8Array | undefined;
  let least = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < MASKS.length; mask++) {
    const dark = drawn.dark.slice();
    for (let i = 0; i < dark.length; i++) {
      if (!drawn.fixed[i] && MASKS[mask](i % size, Math.floor(i / size))) dark[i] ^= 1;
    }
    writeFormat(dark, size, mask);
    const p = penalty(dark, size);
    if (p < least) [best, least] = [dark, p];
  }
  return { size, dark: best! };
}

/** All bytes a size has room for, checks included. */
function total(version: number): number {
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    modules -= (25 * n - 10) * n - 55;
  }
  if (version >= 7) modules -= 36;
  return modules >> 3;
}
const dataBytes = (version: number) => total(version) - CHECK[version - 1] * BLOCKS[version - 1];
/** The length takes one byte in the small sizes and two in the others. With the four bits that say "bytes" it is never whole. */
const lengthBits = (version: number) => (version < 10 ? 8 : 16);
const room = (version: number) => Math.floor((dataBytes(version) * 8 - 4 - lengthBits(version)) / 8);

function dataFor(bytes: Uint8Array, version: number): Uint8Array {
  const out = new Uint8Array(dataBytes(version));
  let at = 0;
  const put = (value: number, bits: number) => {
    for (let i = bits - 1; i >= 0; i--, at++) out[at >> 3] |= ((value >> i) & 1) << (7 - (at & 7));
  };
  put(0b0100, 4);
  put(bytes.length, lengthBits(version));
  for (const b of bytes) put(b, 8);
  // What is left is filled with two bytes in turn, after four empty bits.
  for (let i = Math.ceil((at + 4) / 8), pad = 0xec; i < out.length; i++, pad ^= 0xec ^ 0x11) out[i] = pad;
  return out;
}

/** Multiplication in the field of 256 elements that the checks are worked out in. */
function times(a: number, b: number): number {
  let out = 0;
  for (let i = 7; i >= 0; i--) {
    out = (out << 1) ^ ((out >> 7) * 0x11d);
    if ((b >> i) & 1) out ^= a;
  }
  return out;
}

/** Reed-Solomon: what is left when the data is divided by a polynomial with `degree` known roots. */
function checksFor(data: Uint8Array, degree: number): Uint8Array {
  const divisor = new Uint8Array(degree);
  divisor[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = times(root, 2)) {
    for (let j = 0; j < degree; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] ?? 0);
  }
  const rest = new Uint8Array(degree);
  for (const b of data) {
    const factor = b ^ rest[0];
    rest.copyWithin(0, 1);
    rest[degree - 1] = 0;
    for (let i = 0; i < degree; i++) rest[i] ^= times(divisor[i], factor);
  }
  return rest;
}

/** The data in blocks with checks of their own, a byte of each in turn. The last blocks can be one byte longer. */
function withChecks(data: Uint8Array, version: number): Uint8Array {
  const count = BLOCKS[version - 1];
  const degree = CHECK[version - 1];
  const all = total(version);
  const short = Math.floor(all / count) - degree;
  const long = all % count;
  const blocks: Uint8Array[] = [];
  for (let i = 0, at = 0; i < count; i++) {
    const length = short + (i >= count - long ? 1 : 0);
    blocks.push(data.subarray(at, at + length));
    at += length;
  }
  const checks = blocks.map((b) => checksFor(b, degree));
  const out: number[] = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < degree; i++) for (const c of checks) out.push(c[i]);
  return Uint8Array.from(out);
}

interface Drawing {
  dark: Uint8Array;
  /** Not for data. */
  fixed: Uint8Array;
}

/** What helps a camera find the code and count its modules, and room for the format. */
function patterns(version: number, size: number): Drawing {
  const dark = new Uint8Array(size * size);
  const fixed = new Uint8Array(size * size);
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y * size + x] = on ? 1 : 0;
    fixed[y * size + x] = 1;
  };
  /** Squares in one another. `rings` says how far from the middle it is light. */
  const target = (cx: number, cy: number, reach: number, light: number[]) => {
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) set(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
    }
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const middles = middlesFor(version, size);
  for (const y of middles) {
    for (const x of middles)
      if (!((x === 6 && y === 6) || (x === 6 && y === size - 7) || (x === size - 7 && y === 6))) target(x, y, 2, [1]);
  }
  for (const [x, y] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    target(x, y, 4, [2, 4]);
  writeFormat(dark, size, 0, fixed);
  if (version >= 7) {
    const bits = (version << 12) | remainder(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const [a, b] = [size - 11 + (i % 3), Math.floor(i / 3)];
      set(a, b, ((bits >> i) & 1) === 1);
      set(b, a, ((bits >> i) & 1) === 1);
    }
  }
  return { dark, fixed };
}

function middlesFor(version: number, size: number): number[] {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => size - 7 - i * step)];
}

/** The check bits that follow a number, for the format and the size. */
function remainder(value: number, bits: number, divisor: number): number {
  let rest = value;
  for (let i = 0; i < bits; i++) rest = (rest << 1) ^ ((rest >> (bits - 1)) * divisor);
  return rest;
}

/** The level and the mask, twice. Level M is 00. */
function writeFormat(dark: Uint8Array, size: number, mask: number, fixed?: Uint8Array): void {
  const bits = ((mask << 10) | remainder(mask, 10, 0x537)) ^ 0x5412;
  const set = (x: number, y: number, on: number) => {
    dark[y * size + x] = on;
    if (fixed) fixed[y * size + x] = 1;
  };
  for (let i = 0; i < 15; i++) {
    const on = (bits >> i) & 1;
    if (i < 8) {
      set(8, i < 6 ? i : i + 1, on);
      set(size - 1 - i, 8, on);
    } else {
      set(i === 8 ? 7 : 14 - i, 8, on);
      set(8, size - 15 + i, on);
    }
  }
  set(8, size - 8, 1);
}

/** The bits go up and down in columns two modules wide, from the right, around what is fixed. */
function place({ dark, fixed }: Drawing, size: number, bytes: Uint8Array): void {
  let at = 0;
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--; // the column of the pattern that counts the modules
    for (let n = 0; n < size; n++) {
      const y = up ? size - 1 - n : n;
      for (const x of [right, right - 1]) {
        const i = y * size + x;
        if (fixed[i] || at >= bytes.length * 8) continue;
        dark[i] = (bytes[at >> 3] >> (7 - (at & 7))) & 1;
        at++;
      }
    }
    up = !up;
  }
}

/** How hard it is to read: long runs, squares of one colour, what looks like a corner, and more of one colour than the other. */
function penalty(dark: Uint8Array, size: number): number {
  let sum = 0;
  for (const [along, across] of [
    [1, size],
    [size, 1],
  ]) {
    for (let line = 0; line < size; line++) {
      let run = 0;
      let last = -1;
      let seen = 0;
      for (let i = 0; i < size; i++) {
        const on = dark[line * across + i * along];
        run = on === last ? run + 1 : 1;
        last = on;
        if (run === 5) sum += 3;
        else if (run > 5) sum += 1;
        seen = ((seen << 1) | on) & 0x7ff;
        if (i >= 10 && (seen === 0b10111010000 || seen === 0b00001011101)) sum += 40;
      }
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let i = y * size; i < y * size + size - 1; i++) {
      if (dark[i] === dark[i + 1] && dark[i] === dark[i + size] && dark[i] === dark[i + size + 1]) sum += 3;
    }
  }
  const share = dark.reduce((n, on) => n + on, 0) / dark.length;
  return sum + Math.floor(Math.abs(share - 0.5) * 20) * 10;
}

/** What WPA takes as a password: a phrase, or the key itself. */
export const WIFI_PASSWORD = /^([\x20-\x7e]{8,63}|[0-9a-f]{64})$/i;

/** What a phone's camera takes as a network to join. Every phone that reads WPA here joins WPA2 and WPA3 with it too. */
export function joinText({ name, password }: { name: string; password?: string }): string {
  const plain = (s: string) => s.replace(/[\\;,:"]/g, "\\$&");
  return `WIFI:T:${password ? "WPA" : "nopass"};S:${plain(name)};${password ? `P:${plain(password)};` : ""};`;
}
