import { Color, type ColorName } from "../device/spec";

/**
 * Flat weather icons drawn only in panel colours (black outlines, yellow sun,
 * blue precipitation), as SVG data URIs for <img>. Keyed by met.no symbol
 * codes: https://github.com/metno/weathericons/tree/main/weather (codes only;
 * the artwork here is our own).
 */

const STROKE = `stroke="${Color.black}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;

const CLOUD_PATH = "M27,74 C12,74 11,52 27,51 C27,33 51,28 58,42 C67,31 87,38 82,55 C95,57 93,74 80,74 Z";

function sun(cx: number, cy: number, r: number): string {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const x1 = cx + Math.cos(a) * (r + 7);
    const y1 = cy + Math.sin(a) * (r + 7);
    const x2 = cx + Math.cos(a) * (r + 16);
    const y2 = cy + Math.sin(a) * (r + 16);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${Color.black}" stroke-width="5" stroke-linecap="round"/>`;
  }).join("");
  return `${rays}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${Color.yellow}" ${STROKE}/>`;
}

function moon(cx: number, cy: number, r: number): string {
  // Crescent: outer arc and an inner arc offset to the right.
  const top = `${cx + r * 0.3},${cy - r * 0.95}`;
  const bottom = `${cx + r * 0.3},${cy + r * 0.95}`;
  return `<path d="M${top} A${r},${r} 0 1,0 ${bottom} A${r * 0.8},${r * 0.8} 0 1,1 ${top} Z" fill="${Color.yellow}" ${STROKE}/>`;
}

function cloud(dy = 0, scale = 1, dx = 0): string {
  return `<path transform="translate(${dx},${dy}) scale(${scale})" d="${CLOUD_PATH}" fill="${Color.white}" ${STROKE}/>`;
}

const PRECIP_X: Record<number, number[]> = { 2: [38, 62], 3: [30, 50, 70], 4: [24, 41, 58, 75] };

function drop(x: number): string {
  return `<line x1="${x}" y1="64" x2="${x - 6}" y2="82" stroke="${Color.blue}" stroke-width="6" stroke-linecap="round"/>`;
}

function flake(x: number, y: number): string {
  return `<g stroke="${Color.blue}" stroke-width="4" stroke-linecap="round"><line x1="${x - 6}" y1="${y}" x2="${x + 6}" y2="${y}"/><line x1="${x - 3}" y1="${y - 5}" x2="${x + 3}" y2="${y + 5}"/><line x1="${x + 3}" y1="${y - 5}" x2="${x - 3}" y2="${y + 5}"/></g>`;
}

function precipitation(kind: "rain" | "snow" | "sleet", n: number): string {
  return PRECIP_X[n]
    .map((x, i) => {
      const asFlake = kind === "snow" || (kind === "sleet" && i % 2 === 1);
      return asFlake ? flake(x, i % 2 ? 80 : 70) : drop(x);
    })
    .join("");
}

function bolt(): string {
  return `<path d="M54,58 L42,78 L52,78 L46,96 L66,70 L55,70 L62,58 Z" fill="${Color.yellow}" ${STROKE}/>`;
}

function fog(): string {
  return [62, 74, 86]
    .map(
      (y, i) =>
        `<line x1="${16 + i * 6}" y1="${y}" x2="${84 - i * 4}" y2="${y}" stroke="${Color.black}" stroke-width="5" stroke-linecap="round"/>`,
    )
    .join("");
}

/** `on`: the colour the icon stands on. On anything but white it is drawn in white. */
export function weatherIconSvg(symbol: string | undefined, on: ColorName = "white"): string {
  const code = symbol ?? "cloudy";
  const night = code.endsWith("_night") || code.endsWith("_polartwilight");
  const base = code.replace(/_(day|night|polartwilight)$/, "");
  const body = night ? (x: number, y: number, r: number) => moon(x, y, r) : (x: number, y: number, r: number) => sun(x, y, r);

  const heavy = base.startsWith("heavy");
  const light = base.startsWith("light");
  const intensity = heavy ? 4 : light ? 2 : 3;
  const thunder = base.includes("thunder");
  const kind = base.includes("sleet") ? "sleet" : base.includes("snow") ? "snow" : base.includes("rain") ? "rain" : undefined;
  const precip = kind ? precipitation(kind, intensity) : "";
  const showers = base.includes("showers");

  let svg: string;
  if (base === "clearsky") svg = body(50, 50, 22);
  else if (base === "fair") svg = body(40, 40, 20) + cloud(18, 0.6, 38);
  else if (base === "partlycloudy") svg = body(36, 34, 18) + cloud(4);
  else if (base === "cloudy") svg = cloud(-6);
  else if (base === "fog") svg = cloud(-22) + fog();
  else {
    // precipitation (with or without showers/thunder)
    svg = (showers ? body(32, 24, 15) : "") + cloud(-16) + precip + (thunder ? bolt() : "");
  }
  if (on !== "white") {
    svg = svg.replaceAll(Color.white, "paper").replaceAll(Color.black, Color.white).replaceAll(Color.blue, Color.white);
    svg = svg.replaceAll("paper", Color[on]);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${svg}</svg>`;
}

export function weatherIconUri(symbol: string | undefined, on?: ColorName): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(weatherIconSvg(symbol, on))}`;
}
