import { moonPhase, sunAltitude, sunDay } from "../astro";
import type { Config } from "../config";
import type { WakeWindow } from "../device/schedule";
import { Color } from "../device/spec";
import type { WeatherData } from "../sources/yr";
import { addDays, localDateKey, localParts, startOfLocalDay } from "../time";

/**
 * The weather as a small landscape in the panel's six pure colours: a field,
 * a spruce ridge and a red cottage under whatever the sky is doing.
 *
 * Two rules keep it sharp on the panel:
 *  - Every shape is drawn with shape-rendering="crispEdges" at 1:1 scale.
 *    Anti-aliasing would blend two pigments into a colour the panel does not
 *    have, and the quantizer would turn those pixels into speckles.
 *  - Nothing depends on the minute. The sun and the choice of day or night
 *    come from the wake window (the hours this image hangs on the wall), so
 *    re-rendering between wakes gives the same picture and the same ETag.
 */

export interface SceneModel {
  night: boolean;
  /** Where the sun stands: progress 0-1 from sunrise to sunset, altitude in degrees. */
  sun?: { progress: number; altitude: number };
  /** 0 new, 0.5 full. */
  moon?: number;
  /** 0 clear, 1 fair, 2 partly cloudy, 3 overcast. */
  clouds: 0 | 1 | 2 | 3;
  precip?: { kind: "rain" | "snow" | "sleet"; amount: 1 | 2 | 3 };
  thunder: boolean;
  fog: boolean;
  /** Snow on the ground. */
  snow: boolean;
  /** Fly the flag by the cottage. */
  flag: boolean;
}

export interface SceneInput {
  config: Config;
  window: WakeWindow;
  weather?: WeatherData;
  flag?: boolean;
}

export function buildScene({ config, window, weather, flag }: SceneInput): SceneModel {
  const tz = config.timezone;
  const sky = skyFor(window, config);
  const symbol = weather?.now.symbol;
  const base = (symbol ?? "partlycloudy").replace(/_(day|night|polartwilight)$/, "");
  const kind = base.includes("sleet") ? "sleet" : base.includes("snow") ? "snow" : base.includes("rain") ? "rain" : undefined;
  const clouds =
    base === "clearsky" ? 0 : base === "fair" ? 1 : base === "partlycloudy" || base === "fog" ? 2 : base.includes("showers") ? 2 : 3;

  // met.no's compact forecast has no snow depth, so the ground is a guess:
  // snowing now, or freezing in the winter half of the year.
  const month = localParts(window.start, tz).month;
  const lat = config.location?.lat ?? 60;
  const winter = lat >= 0 ? month >= 11 || month <= 3 : month >= 5 && month <= 9;
  const snow = kind === "snow" || (winter && weather !== undefined && weather.now.temp <= -1);

  return {
    night: sky.night,
    sun: sky.night ? undefined : sky.sun,
    moon: sky.night ? moonPhase(new Date((window.start.getTime() + window.end.getTime()) / 2)) : undefined,
    clouds: weather ? (clouds as SceneModel["clouds"]) : 1,
    precip: kind ? { kind, amount: base.startsWith("heavy") ? 3 : base.startsWith("light") ? 1 : 2 } : undefined,
    thunder: base.includes("thunder"),
    fog: base === "fog",
    snow,
    flag: Boolean(flag),
  };
}

/** Day or night for the window, and where the sun is in the lit part of it. */
function skyFor(window: WakeWindow, config: Config): { night: boolean; sun?: SceneModel["sun"] } {
  const loc = config.location;
  const start = window.start.getTime();
  const end = Math.min(window.end.getTime(), start + 14 * 3_600_000);
  if (!loc) {
    const hour = localParts(new Date((start + end) / 2), config.timezone).hour;
    return { night: hour < 6 || hour >= 20, sun: { progress: 0.5, altitude: 30 } };
  }
  const step = 10 * 60_000;
  const lit: number[] = [];
  let samples = 0;
  for (let t = start; t < end; t += step) {
    samples++;
    if (sunAltitude(new Date(t), loc.lat, loc.lon) > -0.833) {
      // Only the first stretch of daylight: a summer night has light at both ends.
      if (lit.length > 0 && t - lit[lit.length - 1] > step) break;
      lit.push(t);
    }
  }
  if (lit.length / samples < 0.4) return { night: true };
  const mid = new Date((lit[0] + lit[lit.length - 1]) / 2);
  const day = localDateKey(mid, config.timezone);
  const s = sunDay(startOfLocalDay(day, config.timezone), startOfLocalDay(addDays(day, 1), config.timezone), loc.lat, loc.lon);
  const rise = s.sunrise?.getTime() ?? startOfLocalDay(day, config.timezone).getTime();
  const set = s.sunset?.getTime() ?? rise + 86_400_000;
  return {
    night: false,
    sun: {
      progress: Math.min(1, Math.max(0, (mid.getTime() - rise) / (set - rise))),
      altitude: Math.max(0, sunAltitude(mid, loc.lat, loc.lon)),
    },
  };
}

// --- drawing -----------------------------------------------------------------

/** Deterministic pseudo-random numbers, so the same scene is the same pixels. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r0 = (n: number) => Math.round(n);

/** A flat cloud: a pill with two bumps. (x, y) is the left end of its flat underside. */
function cloud(x: number, y: number, s: number): string {
  const w = r0(220 * s);
  const h = r0(64 * s);
  return [
    `<rect x="${r0(x)}" y="${r0(y - h)}" width="${w}" height="${h}" rx="${r0(h / 2)}"/>`,
    `<circle cx="${r0(x + w * 0.36)}" cy="${r0(y - h * 0.95)}" r="${r0(h * 0.62)}"/>`,
    `<circle cx="${r0(x + w * 0.64)}" cy="${r0(y - h * 0.8)}" r="${r0(h * 0.46)}"/>`,
  ].join("");
}

/** A spruce in three tiers, standing on (x, y). */
function spruce(x: number, y: number, h: number): string {
  const w = h * 0.5;
  const tier = (top: number, bottom: number, half: number) =>
    `M${r0(x)},${r0(y - top)} L${r0(x + half)},${r0(y - bottom)} L${r0(x - half)},${r0(y - bottom)} Z`;
  const trunk = `M${r0(x - 4)},${r0(y - h * 0.14)} h8 v${r0(h * 0.14)} h-8 Z`;
  return `<path d="${tier(h, h * 0.58, w * 0.3)} ${tier(h * 0.78, h * 0.32, w * 0.42)} ${tier(h * 0.54, h * 0.1, w * 0.5)} ${trunk}"/>`;
}

function moon(cx: number, cy: number, r: number, phase: number, sky: string): string {
  const disc = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${Color.yellow}"/>`;
  const k = Math.cos(2 * Math.PI * phase); // 1 new, -1 full
  if (k < -0.94) return disc;
  // Shadow: the dark half-disc, widened or narrowed by the terminator ellipse.
  const rx = r0(r * Math.min(0.84, Math.abs(k)));
  const waxing = phase < 0.5;
  const dark = `M${cx},${cy - r} A${r},${r} 0 0 0 ${cx},${cy + r} A${rx},${r} 0 0 ${k > 0 ? 0 : 1} ${cx},${cy - r} Z`;
  const flip = waxing ? "" : ` transform="translate(${2 * cx},0) scale(-1,1)"`;
  // A hair larger than the disc so no yellow rim survives on the dark side.
  return `${disc}<path d="${dark}"${flip} fill="${sky}" stroke="${sky}" stroke-width="2"/>`;
}

/** Height of the spruce ridge's base line at x. */
function ridgeY(x: number, w: number, h: number): number {
  const t = x / w;
  return h - 132 - 46 * t - 16 * Math.sin(t * Math.PI * 2.2 + 0.6);
}

/** Top of the field at x. */
function fieldY(x: number, w: number, h: number): number {
  const t = x / w;
  return h - 74 - 34 * Math.sin(t * Math.PI * 0.9 + 0.35);
}

/** Left part of the sky kept free of clouds, rain and stars for the temperature. */
export const SCENE_TEXT_WIDTH = 540;

export function sceneSvg(m: SceneModel, w: number, h: number): string {
  const sky = m.night ? Color.black : Color.blue;
  const ridge = m.night ? Color.blue : Color.black;
  const field = m.snow ? Color.white : Color.green;
  const rand = rng(7);
  const out: string[] = [];
  out.push(`<rect width="${w}" height="${h}" fill="${sky}"/>`);

  if (m.night && m.clouds < 3) {
    const stars: string[] = [];
    for (let i = 0; i < 46; i++) {
      const x = r0(20 + rand() * (w - 40));
      const y = r0(16 + rand() * (h - 210));
      const big = rand() > 0.82;
      if (x < SCENE_TEXT_WIDTH && y > 30) continue;
      stars.push(
        big ? `<path d="M${x - 7},${y - 1} h6 v-6 h2 v6 h6 v2 h-6 v6 h-2 v-6 h-6 Z"/>` : `<rect x="${x}" y="${y}" width="4" height="4"/>`,
      );
    }
    out.push(`<g fill="${Color.white}">${stars.join("")}</g>`);
  }

  // Sun or moon. Hidden entirely under an overcast sky.
  if (m.clouds < 3 || m.fog) {
    if (m.sun) {
      const r = 62;
      const x = r0(SCENE_TEXT_WIDTH + 90 + m.sun.progress * (w - SCENE_TEXT_WIDTH - 220));
      const base = ridgeY(x, w, h) - 26;
      const y = r0(base + r * 0.3 - (Math.min(m.sun.altitude, 50) / 50) * (base - 96));
      out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${Color.yellow}"/>`);
    } else if (m.moon !== undefined) {
      out.push(moon(w - 120, 152, 54, m.moon, sky));
    }
  }

  // The spruce ridge: a base line with a row of triangles on top.
  const pts: string[] = [`0,${h}`, `0,${r0(ridgeY(0, w, h))}`];
  for (let x = -10; x < w + 30; ) {
    const tw = 30 + rand() * 26;
    const th = 34 + rand() * 46;
    const mid = x + tw / 2;
    pts.push(`${r0(x)},${r0(ridgeY(x, w, h))}`, `${r0(mid)},${r0(ridgeY(mid, w, h) - th)}`, `${r0(x + tw)},${r0(ridgeY(x + tw, w, h))}`);
    x += tw * (0.62 + rand() * 0.3);
  }
  pts.push(`${w},${r0(ridgeY(w, w, h))}`, `${w},${h}`);
  out.push(`<polygon points="${pts.join(" ")}" fill="${ridge}"/>`);

  // The field.
  const f: string[] = [`M0,${h} L0,${r0(fieldY(0, w, h))}`];
  for (let x = 40; x <= w; x += 40) f.push(`L${x},${r0(fieldY(x, w, h))}`);
  f.push(`L${w},${h} Z`);
  out.push(`<path d="${f.join(" ")}" fill="${field}"/>`);

  if (m.fog) {
    // Banks of fog along the ridge, clear of the temperature on the left.
    const y = r0(ridgeY(w * 0.7, w, h));
    const x = SCENE_TEXT_WIDTH - 30;
    out.push(
      `<g fill="${Color.white}">`,
      `<rect x="${x + 110}" y="${y - 52}" width="${w}" height="16" rx="8"/>`,
      `<rect x="${x}" y="${y - 16}" width="${r0((w - x) * 0.78)}" height="16" rx="8"/>`,
      `<rect x="${x + 190}" y="${y + 20}" width="${w}" height="16" rx="8"/>`,
      "</g>",
    );
  }

  // The cottage, with a flagpole on flag days.
  const hx = r0(w * 0.69);
  const hy = r0(fieldY(hx + 50, w, h)) + 6;
  const bw = 104;
  const bh = 54;
  const roof = m.snow ? Color.white : Color.black;
  out.push(
    `<rect x="${hx + 66}" y="${hy - bh - 52}" width="14" height="30" fill="${Color.red}"/>`,
    `<polygon points="${hx - 14},${hy - bh + 2} ${hx + bw / 2},${hy - bh - 46} ${hx + bw + 14},${hy - bh + 2}" fill="${Color.white}"/>`,
    `<polygon points="${hx - 2},${hy - bh + 2} ${hx + bw / 2},${hy - bh - 37} ${hx + bw + 2},${hy - bh + 2}" fill="${roof}"/>`,
    `<rect x="${hx}" y="${hy - bh}" width="${bw}" height="${bh}" fill="${Color.red}"/>`,
    `<rect x="${hx + 14}" y="${hy - bh + 14}" width="26" height="26" fill="${Color.white}"/>`,
    `<rect x="${hx + 18}" y="${hy - bh + 18}" width="18" height="18" fill="${m.night ? Color.yellow : Color.black}"/>`,
    `<rect x="${hx + 62}" y="${hy - 40}" width="24" height="40" fill="${Color.white}"/>`,
    `<rect x="${hx + 66}" y="${hy - 36}" width="16" height="36" fill="${m.night ? Color.yellow : Color.black}"/>`,
  );
  if (m.flag) {
    const px = hx - 64;
    const top = hy - 172;
    out.push(
      `<rect x="${px}" y="${top}" width="6" height="172" fill="${Color.white}"/>`,
      `<rect x="${px + 6}" y="${top + 4}" width="80" height="50" fill="${Color.white}"/>`,
      `<rect x="${px + 9}" y="${top + 7}" width="74" height="44" fill="${Color.blue}"/>`,
      `<rect x="${px + 31}" y="${top + 7}" width="10" height="44" fill="${Color.yellow}"/>`,
      `<rect x="${px + 9}" y="${top + 24}" width="74" height="10" fill="${Color.yellow}"/>`,
    );
  }

  // Spruces in front of the ridge.
  const trees = [
    [w * 0.045, 150],
    [w * 0.11, 104],
    [w * 0.9, 128],
    [w * 0.955, 176],
    [w * 0.58, 92],
  ];
  out.push(`<g fill="${Color.black}">${trees.map(([x, th]) => spruce(x, fieldY(x, w, h) + 2, th)).join("")}</g>`);

  // Clouds, kept to the right of the temperature.
  const c: string[] = [];
  const x0 = SCENE_TEXT_WIDTH;
  if (m.clouds === 1) c.push(cloud(x0 + 70, 150, 0.8));
  if (m.clouds === 2) c.push(cloud(x0 + 30, 112, 0.8), cloud(x0 + 250, 152, 1), cloud(w - 190, 214, 0.5));
  if (m.clouds === 3) {
    // A ceiling: a white band with a scalloped underside, heavier to the right.
    c.push(`<rect x="0" y="0" width="${w}" height="34"/>`, `<rect x="${x0}" y="0" width="${w - x0}" height="60"/>`);
    for (let x = -20; x < w + 60; ) {
      const heavy = x > x0 - 40;
      const r = r0((heavy ? 56 : 26) + rand() * (heavy ? 34 : 12));
      c.push(`<circle cx="${r0(x)}" cy="${heavy ? 62 : 30}" r="${r}"/>`);
      x += r * 1.25;
    }
  }
  out.push(`<g fill="${Color.white}">${c.join("")}</g>`);

  if (m.thunder) {
    const bx = w - 150;
    const by = m.clouds === 3 ? 140 : 176;
    out.push(
      `<polygon points="${bx},${by} ${bx - 44},${by + 74} ${bx - 14},${by + 74} ${bx - 40},${by + 138} ${bx + 34},${by + 50} ${bx + 2},${by + 50} ${bx + 30},${by}" fill="${Color.yellow}"/>`,
    );
  }

  if (m.precip) {
    const top = m.clouds === 3 ? 150 : 250;
    const bottom = h - 24;
    const stepX = [86, 62, 44][m.precip.amount - 1];
    const stepY = [74, 62, 50][m.precip.amount - 1];
    const marks: string[] = [];
    let row = 0;
    for (let y = top; y < bottom; y += stepY, row++) {
      for (let x = x0 + 30 + (row % 2) * (stepX / 2); x < w - 10; x += stepX) {
        const jx = r0(x + (rand() - 0.5) * 16);
        const jy = r0(y + (rand() - 0.5) * 16);
        const flake = m.precip.kind === "snow" || (m.precip.kind === "sleet" && rand() > 0.5);
        marks.push(flake ? `<circle cx="${jx}" cy="${jy}" r="6"/>` : `<path d="M${jx},${jy} l6,0 l-12,30 l-6,0 Z"/>`);
      }
    }
    out.push(`<g fill="${Color.white}">${marks.join("")}</g>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${out.join("")}</svg>`;
}

export function sceneUri(m: SceneModel, w: number, h: number): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(sceneSvg(m, w, h))}`;
}
