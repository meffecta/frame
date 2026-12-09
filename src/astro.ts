/**
 * Sun and moon, computed locally (no API). Accurate to about a minute for
 * sunrise and sunset, which is plenty for a wall display.
 */

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

/** Sun altitude above the horizon in degrees. */
export function sunAltitude(date: Date, lat: number, lon: number): number {
  const d = date.getTime() / DAY_MS + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD; // mean anomaly
  const q = 280.459 + 0.98564736 * d; // mean longitude
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const decl = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = 18.697374558 + 24.06570982441908 * d; // hours
  const H = (gmst * 15 + lon) * RAD - ra;
  const alt = Math.asin(Math.sin(lat * RAD) * Math.sin(decl) + Math.cos(lat * RAD) * Math.cos(decl) * Math.cos(H));
  return alt / RAD;
}

export interface SunDay {
  sunrise?: Date;
  sunset?: Date;
  /** Minutes of daylight between dayStart and dayEnd. */
  daylightMinutes: number;
  /** Highest altitude reached, degrees. */
  maxAltitude: number;
}

const HORIZON = -0.833; // refraction + solar radius

/** Sunrise and sunset within [dayStart, dayEnd) (pass a local day's bounds). */
export function sunDay(dayStart: Date, dayEnd: Date, lat: number, lon: number): SunDay {
  const step = 5 * 60_000;
  let sunrise: Date | undefined;
  let sunset: Date | undefined;
  let maxAltitude = -90;
  let up = 0;
  let prevT = dayStart.getTime();
  let prev = sunAltitude(dayStart, lat, lon) - HORIZON;
  for (let t = prevT + step; t <= dayEnd.getTime(); t += step) {
    const cur = sunAltitude(new Date(t), lat, lon) - HORIZON;
    maxAltitude = Math.max(maxAltitude, cur + HORIZON);
    const cross = prev !== cur ? prevT + (step * (0 - prev)) / (cur - prev) : t;
    if (prev < 0 && cur >= 0) {
      if (!sunrise) sunrise = new Date(cross);
      up += t - cross;
    } else if (prev >= 0 && cur < 0) {
      sunset = new Date(cross);
      up += cross - prevT;
    } else if (prev >= 0 && cur >= 0) up += step;
    prev = cur;
    prevT = t;
  }
  return { sunrise, sunset, daylightMinutes: Math.round(up / 60_000), maxAltitude };
}

/** Moon phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export function moonPhase(date: Date): number {
  const SYNODIC = 29.530588853;
  const newMoon = Date.UTC(2000, 0, 6, 18, 14); // a known new moon
  const phase = ((date.getTime() - newMoon) / DAY_MS / SYNODIC) % 1;
  return phase < 0 ? phase + 1 : phase;
}
