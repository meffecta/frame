import { describe, expect, it } from "vitest";
import { findPlaces, PlacesError } from "../src/editor/places";

describe("finding a place", () => {
  const answer = (body: unknown, status = 200) => {
    const asked: URL[] = [];
    const get = (async (url: string) => {
      asked.push(new URL(url));
      return Response.json(body, { status });
    }) as unknown as typeof fetch;
    return { get, asked };
  };

  it("says where each one is, and tells those of the same name apart", async () => {
    const { get, asked } = answer({
      results: [
        {
          name: "Exby",
          latitude: 1.234567,
          longitude: -2.5,
          timezone: "Europe/Stockholm",
          country: "Sverige",
          admin1: "Exby",
          admin2: "Norra",
        },
        { name: "Exby", latitude: 3, longitude: 4 },
        { name: "Exby", latitude: 5, longitude: 6 },
      ],
    });
    expect(await findPlaces("Exby å", "sv-SE", get)).toEqual([
      { name: "Exby", within: "Norra, Sverige", lat: 1.2346, lon: -2.5, timezone: "Europe/Stockholm" },
      { name: "Exby", within: "", lat: 3, lon: 4, timezone: undefined },
    ]);
    expect(Object.fromEntries(asked[0].searchParams)).toMatchObject({ name: "Exby å", language: "sv" });
  });

  it("finds nothing when the answer has no results", async () => {
    expect(await findPlaces("Nowhere", "en-GB", answer({ generationtime_ms: 1 }).get)).toEqual([]);
  });

  it("says so when the service fails, without its own words", async () => {
    for (const { get } of [answer({ reason: "secret words" }, 500), answer({ results: "?" })]) {
      const error = await findPlaces("Exby", "en-GB", get).catch((e) => e);
      expect(error).toBeInstanceOf(PlacesError);
      expect(error.message).toMatch(/^The search for places does not answer/);
    }
  });
});
