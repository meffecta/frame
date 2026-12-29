/**
 * Offline fixture world: fixed clock, config and a fetch stub serving the
 * files in this folder. Used by tests and `pnpm render` so layouts can be
 * iterated on without network access or secrets.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RawConfig } from "../src/config";

const here = dirname(fileURLToPath(import.meta.url));

/** 09:20 local on Wednesday 2026-12-09, just after yr-compact.json was issued. */
export const FIXTURE_NOW = new Date("2026-12-09T08:20:00Z");

export const FIXTURE_CONFIG: RawConfig & Record<string, string> = {
  TIMEZONE: "Europe/Stockholm",
  LOCALE: "sv-SE",
  LATITUDE: "59.9139",
  LONGITUDE: "10.7522",
  LOCATION_NAME: "Oslo",
  WAKE_TIMES: "06:00,12:00,17:00",
  MET_USER_AGENT: "eink-frame-fixture/0.1",
  CALENDARS: "Familj|black|https://fixture.invalid/family.ics; Sam|green|https://fixture.invalid/sam.ics",
  PEOPLE: "Alva|red; Noah|blue; Sam|green; Maja|yellow",
  CALENDAR_DAYS: "7",
  ELECTRICITY_AREA: "SE3",
};

export function fixtureFile(name: string): string {
  return readFileSync(join(here, name), "utf8");
}

export const fixtureFetch: typeof fetch = async (input) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname === "api.met.no") {
    return new Response(fixtureFile("yr-compact.json"), {
      headers: { "Content-Type": "application/json", Expires: new Date(FIXTURE_NOW.getTime() + 1_800_000).toUTCString() },
    });
  }
  if (url.hostname === "sholiday.faboul.se" && url.pathname.endsWith("/2026/12")) {
    return new Response(fixtureFile("almanac-2026-12.json"), { headers: { "Content-Type": "application/json" } });
  }
  if (url.hostname === "www.elprisetjustnu.se" && url.pathname.endsWith("/2026/12-09_SE3.json")) {
    return new Response(fixtureFile("electricity-2026-12-09.json"), { headers: { "Content-Type": "application/json" } });
  }
  if (url.hostname === "api.zitat-service.de") {
    return Response.json(JSON.parse(fixtureFile("quote.json"))[url.searchParams.get("language") ?? "de"]);
  }
  if (url.hostname === "fixture.invalid") {
    try {
      return new Response(fixtureFile(url.pathname.slice(1)), { headers: { "Content-Type": "text/calendar" } });
    } catch {
      return new Response("not found", { status: 404 });
    }
  }
  return new Response(`fixtureFetch: no fixture for ${url}`, { status: 599 });
};
