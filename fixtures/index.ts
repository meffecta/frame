/**
 * Offline fixture world: fixed clock, config and a fetch stub serving the
 * files in this folder. Used by tests and `pnpm render` so layouts can be
 * iterated on without network access or secrets.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Config, configFor } from "../src/config";
import { Settings } from "../src/content";

const here = dirname(fileURLToPath(import.meta.url));

/** 09:20 local on Wednesday 2026-12-09, just after yr-compact.json was issued. */
export const FIXTURE_NOW = new Date("2026-12-09T08:20:00Z");

/** What would be under Content. */
export const FIXTURE_SETTINGS: Settings = Settings.parse({
  timezone: "Europe/Stockholm",
  locale: "sv-SE",
  place: { lat: 59.9139, lon: 10.7522, name: "Oslo" },
  people: [
    { name: "Alva", color: "red", birthday: "2018-01-14" },
    { name: "Noah", color: "blue", birthday: "2015-06-02" },
    { name: "Sam", color: "green", birthday: "1984-12-24" },
    { name: "Maja", color: "yellow" },
    { name: "Farmor", birthday: "1951-03-30" },
  ],
  calendars: [
    { id: "c1", name: "Familj", color: "black", url: "https://fixture.invalid/family.ics" },
    { id: "c2", name: "Sam", color: "green", url: "https://fixture.invalid/sam.ics" },
  ],
  networks: [{ id: "w1", name: "Gäster", password: "fixture-password" }],
  sources: { weather: { contact: "fixture@example.com" }, electricity: { area: "SE3" } },
});

/** The fixture world's config, with other settings where a test wants them. */
export const fixtureConfig = (over: Partial<Settings> = {}, secrets: Config["secrets"] = {}): Config =>
  configFor({ ...FIXTURE_SETTINGS, ...over }, secrets);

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
