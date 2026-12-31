import { z } from "zod";
import { msg, Told } from "../told";

/**
 * Where a town or village is, from Open-Meteo's search in the GeoNames list.
 * Free without a key for non-commercial use, up to 10,000 searches a day. The
 * editor names both next to what was found, as the licence (CC BY 4.0) asks.
 */
const SEARCH = "https://geocoding-api.open-meteo.com/v1/search";

export interface Place {
  name: string;
  /** What tells it from others of the same name: region and country. */
  within: string;
  lat: number;
  lon: number;
  timezone?: string;
}

/** Says what went wrong in words for the one who searched. */
export class PlacesError extends Told {}

const Found = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        timezone: z.string().optional(),
        country: z.string().optional(),
        admin1: z.string().optional(),
        admin2: z.string().optional(),
      }),
    )
    .default([]),
});

// MET Norway takes no more than four decimals.
const rounded = (degrees: number) => Math.round(degrees * 1e4) / 1e4;

export async function findPlaces(name: string, locale: string, get: typeof fetch): Promise<Place[]> {
  const query = new URLSearchParams({ name, count: "6", language: locale.split("-")[0], format: "json" });
  let found: z.output<typeof Found>;
  try {
    const res = await get(`${SEARCH}?${query}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    found = Found.parse(await res.json());
  } catch {
    throw new PlacesError(msg("The search for places does not answer. Try again, or fill in the numbers yourself."));
  }
  const places = found.results.map((p) => ({
    name: p.name,
    within: [...new Set([p.admin2, p.admin1, p.country])].filter((part) => part && part !== p.name).join(", "),
    lat: rounded(p.latitude),
    lon: rounded(p.longitude),
    timezone: p.timezone,
  }));
  // The most likely comes first, and nobody could choose between two that read the same.
  return places.filter((p, i) => places.findIndex((q) => q.name === p.name && q.within === p.within) === i);
}
