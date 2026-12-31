/**
 * Draw the example boards on the website (site/): an English-speaking family on a fixed day.
 *
 *   pnpm exec tsx scripts/site-images.ts
 *
 * Writes site/boards/, site/widgets/, site/layouts.js and the widget list in site/index.html. Run it again when a
 * widget or a bundled layout changes. A new widget appears on the site by itself.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { FIXTURE_SETTINGS, fixtureConfig, fixtureFetch, fixtureFile } from "../fixtures/index";
import { encodePreviewPng } from "../src/device/png";
import { Code } from "../src/device/spec";
import { place } from "../src/layout/engine";
import { parseLayout, type WidgetType, widgets } from "../src/layout/schema";
import { renderDashboard } from "../src/pipeline";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { loadNodeAssets } from "./node-assets";

/** Title, first day, and start and end time for an event that is not all day. */
type Event = [title: string, date: string, start?: string, end?: string];

const FAMILY: Event[] = [
  ["Alva: gym bag", "20261210"],
  ["Alva: swimming", "20261210", "1800", "1845"],
  ["Pick up Noah", "20261210", "1600", "1615"],
  ["Noah: school trip, packed lunch", "20261211"],
  ["Pick up Noah", "20261211", "1500", "1515"],
  ["Noah: football", "20261211", "1700", "1800"],
  ["Return Alva's library books", "20261211"],
  ["Dinner next door", "20261211", "1830", "2100"],
  ["Maja: book club", "20261210", "1930", "2130"],
  ["Granny visits", "20261212"],
  ["Noah: birthday party", "20261213", "1300", "1500"],
  ["Christmas concert", "20261214", "1800", "1930"],
];
const SAM: Event[] = [
  ["Dentist", "20261210", "1430", "1515"],
  ["Office in Gothenburg", "20261211", "0800", "1700"],
];

const NOTES: BoardState["notes"] = [
  { id: "n1", text: "Call Grandma", person: "Maja" },
  { id: "n2", text: "Water the plants" },
  { id: "n3", text: "Bins out on Friday", until: "2026-12-11" },
];

const STATE: Partial<BoardState> = {
  lists: { shopping: { items: ["Milk", "Eggs", "Oats", "Oranges", "Soap", "Candles"] } },
  meals: { "2026-12-10": "Lentil soup", "2026-12-11": "Next door", "2026-12-12": "Tacos", "2026-12-13": "Fish pie" },
  countdowns: [{ id: "christmas", title: "Christmas Eve", date: "2026-12-24" }],
};

function ics(name: string, events: Event[]): string {
  const body = events.flatMap(([title, date, start, end], i) => [
    "BEGIN:VEVENT",
    `UID:${i}@${name}`,
    // Central European winter time: local time minus one hour.
    start ? `DTSTART:${utc(date, start)}` : `DTSTART;VALUE=DATE:${date}`,
    ...(end ? [`DTEND:${utc(date, end)}`] : []),
    `SUMMARY:${title.replaceAll(",", "\\,")}`,
    "END:VEVENT",
  ]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//site//EN", `X-WR-CALNAME:${name}`, ...body, "END:VCALENDAR", ""].join("\r\n");
}

function utc(date: string, time: string): string {
  return `${date}T${String(Number(time.slice(0, 2)) - 1).padStart(2, "0")}${time.slice(2)}00Z`;
}

const siteFetch: typeof fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.endsWith("/family.ics")) return new Response(ics("Family", FAMILY));
  if (url.endsWith("/sam.ics")) return new Response(ics("Sam", SAM));
  if (url.endsWith("/12-10_SE3.json")) {
    return new Response(
      fixtureFile("electricity-2026-12-09.json").replaceAll("2026-12-10", "2026-12-11").replaceAll("2026-12-09", "2026-12-10"),
    );
  }
  return fixtureFetch(input, init);
};

/** The same weather and prices two days later: the fixtures have no hours for the weekend. */
const weekendFetch: typeof fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const shift = (text: string, days: number) =>
    text.replace(/2026-12-(\d\d)/g, (_, d) => new Date(Date.UTC(2026, 11, Number(d) + days)).toISOString().slice(0, 10));
  if (url.includes("api.met.no")) return new Response(shift(await (await siteFetch(input, init)).text(), 2));
  if (url.endsWith("/12-12_SE3.json")) return new Response(shift(fixtureFile("electricity-2026-12-09.json"), 3));
  return siteFetch(input, init);
};

const config = fixtureConfig({
  locale: "en-GB",
  people: [
    { name: "Alva", color: "red", birthday: "2019-05-21" },
    { name: "Noah", color: "blue", birthday: "2016-12-16" },
    { name: "Sam", color: "green" },
    { name: "Maja", color: "yellow" },
    { name: "Grandma", birthday: "1952-02-02" },
  ],
  calendars: FIXTURE_SETTINGS.calendars.map((c) => (c.name === "Sam" ? c : { ...c, name: "Family" })),
});
const assets = loadNodeAssets();
mkdirSync("site/boards", { recursive: true });

async function render(name: string, layout: unknown, now: string, fetch = siteFetch) {
  // Without a notes widget, notes for everyone go in the shared row. Leave them out there: the example stays easy to read.
  const shared = JSON.stringify(layout).includes('"notes"');
  const notes = NOTES.filter((n) => shared || n.person);
  const state = new MemoryStateStore({ ...emptyState(), ...STATE, notes });
  const result = await renderDashboard({ config, now: new Date(now), store: new MemoryStore(), fetch, assets, state }, { layout });
  const problems = [...config.problems, ...result.layoutProblems];
  if (problems.length > 0) throw new Error(`${name}: ${problems.join("; ")}`);
  return result;
}

async function draw(name: string, file: string, now: string, fetch = siteFetch) {
  const { codes, width, height } = await render(name, JSON.parse(readFileSync(file, "utf8")), now, fetch);
  writeFileSync(`site/boards/${name}.png`, await encodePreviewPng(codes, width, height, "panel"));
  console.log(`site/boards/${name}.png`);
}

// The three default wake times, 06:00, 12:00 and 17:00 local. The top of the page continues this board's band.
for (const [time, utcHour] of [
  ["06", "05"],
  ["12", "11"],
  ["17", "16"],
]) {
  await draw(`today-${time}`, "layouts/today.json", `2026-12-10T${utcHour}:00:00Z`);
}

// One frame, by the day and the hour: Friday morning, Saturday, and an evening.
await draw("weekday", "layouts/today.json", "2026-12-11T05:00:00Z");
await draw("weekend", "layouts/kitchen.json", "2026-12-12T08:00:00Z", weekendFetch);
await draw("evening", "layouts/standard/portrait.json", "2026-12-10T16:00:00Z");

const layouts = [];
for (const [id, file] of [
  ["family", "layouts/standard/portrait.json"],
  ["today", "layouts/today.json"],
  ["kitchen", "layouts/kitchen.json"],
  ["minimal", "layouts/minimal.json"],
]) {
  if (id !== "today") await draw(id, file, "2026-12-10T11:00:00Z");
  const source = readFileSync(file, "utf8").trimEnd();
  const { layout, problems } = parseLayout(JSON.parse(source));
  if (!layout) throw new Error(`${file}: ${problems.join("; ")}`);
  // One box per row, in panel pixels: top and height.
  const { placed } = place(layout);
  const rows: { y: number; h: number }[] = [];
  let i = 0;
  for (const row of layout.rows) {
    rows.push({ y: placed[i].rect.y, h: placed[i].rect.h });
    i += row.widgets.length;
  }
  layouts.push({ id, file, image: `boards/${id === "today" ? "today-12" : id}.png`, source, rows });
}
writeFileSync(
  "site/layouts.js",
  `// biome-ignore-all format: generated\n// Generated by scripts/site-images.ts from layouts/. Do not edit by hand.\nwindow.LAYOUTS = ${JSON.stringify(layouts, null, 2)};\n`,
);
console.log("site/layouts.js");

/** How a widget is shown in the list on the site, where the usual box and its default options don't do it justice. */
const SAMPLES: Partial<Record<WidgetType, { height?: number; [option: string]: unknown }>> = {
  date: { height: 256 },
  sun: { height: 108, align: "left" },
  weather: { height: 256, align: "left" },
  hours: { height: 264 },
  dayline: { height: 130 },
  forecast: { height: 180, days: 5 },
  people: { height: 640 },
  countdown: { height: 130 },
  birthdays: { height: 190 },
  electricity: { height: 150 },
  text: { height: 80, text: "Shoes off, please", weight: 600 },
};
const MARGIN = 32;
rmSync("site/widgets", { recursive: true, force: true });
mkdirSync("site/widgets", { recursive: true });
const items: string[] = [];
for (const type of Object.keys(widgets) as WidgetType[]) {
  const { height = 230, ...options } = SAMPLES[type] ?? {};
  const layout = { margin: MARGIN, gap: 0, rows: [{ height, widgets: [{ type, ...options }] }] };
  const { x, y, w, h } = place(parseLayout(layout).layout!).placed[0].rect;
  const board = await render(type, layout, "2026-12-10T11:00:00Z");
  const codes = Uint8Array.from({ length: w * h }, (_, i) => board.codes[(y + Math.floor(i / w)) * board.width + x + (i % w)]);
  // A widget that only leaves room has nothing to show.
  if (codes.every((c) => c === Code.white)) continue;
  writeFileSync(`site/widgets/${type}.png`, await encodePreviewPng(codes, w, h, "panel"));
  const { description = "" } = widgets[type];
  items.push(
    `          <li>
            <h3>${type}</h3>
            <p>${escapeHtml(description)}</p>
            <img src="widgets/${type}.png" width="${w}" height="${h}" loading="lazy" alt="The ${type} widget with example data." />
          </li>`,
  );
}
const page = readFileSync("site/index.html", "utf8");
const list = /(<!-- widgets:start[^>]*-->\n)[\s\S]*?( *<!-- widgets:end -->)/;
if (!list.test(page)) throw new Error("site/index.html has lost its widgets:start / widgets:end markers");
writeFileSync(
  "site/index.html",
  page.replace(list, (_, start, end) => `${start}${items.join("\n")}\n${end}`),
);
console.log(`site/index.html: ${items.length} widgets`);

function escapeHtml(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
