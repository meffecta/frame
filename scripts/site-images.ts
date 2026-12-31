/**
 * Draw the example boards on the website (site/), in every language: a family on a fixed day.
 *
 *   pnpm site:images
 *
 * Writes boards/ and widgets/ for each language, and site/layouts.js. Run it again when a
 * widget or a bundled layout changes. A new widget appears on the site by itself.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-wasm";
import { crop, dither, PLAIN } from "../editor/photo";
import { FIXTURE_SETTINGS, fixtureConfig, fixtureFetch, fixtureFile } from "../fixtures/index";
import { CODES, LANGUAGES, type LanguageCode } from "../languages/index";
import type { PhotoEdit } from "../src/backgrounds";
import { encodePreviewPng } from "../src/device/png";
import { Code, pixelsOf } from "../src/device/spec";
import { place } from "../src/layout/engine";
import { type LayoutInput, parseLayout, type WidgetType, widgets } from "../src/layout/schema";
import { previewLayout, renderDashboard } from "../src/pipeline";
import { type BoardState, emptyState, MemoryStateStore } from "../src/state/state";
import { MemoryStore } from "../src/store";
import { loadNodeAssets } from "./node-assets";
import { folderOf, type SiteSay, siteSpeaker } from "./site-page";

/** Title, first day, and start and end time for an event that is not all day. */
type Event = [title: string, date: string, start?: string, end?: string];

/** The family's calendars, notes and lists, in the language of the page. */
function example(t: SiteSay) {
  const family: Event[] = [
    [t("Alva: gym bag"), "20261210"],
    [t("Alva: swimming"), "20261210", "1800", "1845"],
    [t("Pick up Noah"), "20261210", "1600", "1615"],
    [t("Noah: school trip, packed lunch"), "20261211"],
    [t("Pick up Noah"), "20261211", "1500", "1515"],
    [t("Noah: football"), "20261211", "1700", "1800"],
    [t("Return Alva's library books"), "20261211"],
    [t("Dinner next door"), "20261211", "1830", "2100"],
    [t("Maja: book club"), "20261210", "1930", "2130"],
    [t("Granny visits"), "20261212"],
    [t("Noah: birthday party"), "20261213", "1300", "1500"],
    [t("Christmas concert"), "20261214", "1800", "1930"],
  ];
  const sam: Event[] = [
    [t("Dentist"), "20261210", "1430", "1515"],
    [t("Office in Gothenburg"), "20261211", "0800", "1700"],
  ];
  const notes: BoardState["notes"] = [
    { id: "n1", text: t("Call Grandma"), person: "Maja" },
    { id: "n2", text: t("Water the plants") },
    { id: "n3", text: t("Bins out on Friday"), until: "2026-12-11" },
  ];
  const state: Partial<BoardState> = {
    lists: { shopping: { items: [t("Milk"), t("Eggs"), t("Oats"), t("Oranges"), t("Soap"), t("Candles")] } },
    meals: { "2026-12-10": t("Lentil soup"), "2026-12-11": t("Next door"), "2026-12-12": t("Tacos"), "2026-12-13": t("Fish pie") },
    countdowns: [{ id: "christmas", title: t("Christmas Eve"), date: "2026-12-24" }],
  };
  return { family, sam, notes, state };
}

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

const urlOf = (input: Parameters<typeof fetch>[0]) => String(input instanceof Request ? input.url : input);
const shift = (text: string, days: number) =>
  text.replace(/2026-12-(\d\d)/g, (_, d) => new Date(Date.UTC(2026, 11, Number(d) + days)).toISOString().slice(0, 10));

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
  qr: { address: "frame.meffecta.com" },
  text: { height: 80, text: "", weight: 600 },
};
const MARGIN = 32;
/** 12:00 local. */
const NOON = "2026-12-10T11:00:00Z";
const LAYOUTS = [
  ["family", "layouts/standard/portrait.json"],
  ["today", "layouts/today.json"],
  ["kitchen", "layouts/kitchen.json"],
  ["minimal", "layouts/minimal.json"],
] as const;

/** Boards with a photo behind them, from fixtures/photos/. */
const PHOTOS: { id: string; now?: string; edit?: Partial<PhotoEdit>; layout: LayoutInput }[] = [
  {
    id: "lake",
    layout: {
      boxes: 85,
      margin: 64,
      gap: 40,
      rows: [
        {
          height: 236,
          widgets: [
            { type: "date", span: 3, box: false },
            { type: "weather", span: 2, align: "right", box: false },
          ],
        },
        { height: "fill", widgets: [{ type: "space" }] },
        { height: 540, widgets: [{ type: "people" }] },
      ],
    },
  },
  {
    // The family walks to the left, so the events are on the right.
    id: "beach",
    layout: {
      orientation: "landscape",
      theme: { font: "Jost" },
      boxes: 55,
      margin: 72,
      gap: 56,
      rows: [
        {
          height: 230,
          widgets: [
            { type: "date", span: 3, box: false },
            { type: "weather", span: 2, align: "right", box: false },
          ],
        },
        { height: "fill", widgets: [{ type: "space" }] },
        {
          height: 210,
          widgets: [
            { type: "space", span: 5 },
            { type: "upcoming", span: 6, weather: false, ink: "white" },
          ],
        },
      ],
    },
  },
  {
    id: "dog",
    now: "2026-12-10T16:00:00Z",
    layout: {
      theme: { font: "Bitter" },
      boxes: 85,
      margin: 64,
      gap: 40,
      rows: [
        { height: "fill", widgets: [{ type: "space" }] },
        {
          height: 236,
          widgets: [
            { type: "date", span: 3 },
            { type: "weather", span: 2, align: "right" },
          ],
        },
      ],
    },
  },
];

const assets = loadNodeAssets();
for (const code of CODES) await drawAll(code);
// After the boards: drawing those is what starts resvg.
for (const photo of PHOTOS) await drawPhoto(photo);
writeLayouts();

async function drawAll(code: LanguageCode) {
  const { t } = await siteSpeaker(code);
  const { family, sam, notes, state } = example(t);
  const folder = `site/${folderOf(code)}`;
  const config = fixtureConfig({
    locale: LANGUAGES[code].locale,
    people: [
      { name: "Alva", color: "red", birthday: "2019-05-21" },
      { name: "Noah", color: "blue", birthday: "2016-12-16" },
      { name: "Sam", color: "green" },
      { name: "Maja", color: "yellow" },
      { name: t("Grandma"), birthday: "1952-02-02" },
    ],
    calendars: FIXTURE_SETTINGS.calendars.map((c) => (c.name === "Sam" ? c : { ...c, name: t("Family#calendar") })),
  });

  const siteFetch: typeof fetch = async (input, init) => {
    const url = urlOf(input);
    if (url.endsWith("/family.ics")) return new Response(ics(t("Family#calendar"), family));
    if (url.endsWith("/sam.ics")) return new Response(ics("Sam", sam));
    if (url.endsWith("/12-10_SE3.json")) return new Response(shift(fixtureFile("electricity-2026-12-09.json"), 1));
    return fixtureFetch(input, init);
  };
  /** The same weather and prices two days later: the fixtures have no hours for the weekend. */
  const weekendFetch: typeof fetch = async (input, init) => {
    const url = urlOf(input);
    if (url.includes("api.met.no")) return new Response(shift(await (await siteFetch(input, init)).text(), 2));
    if (url.endsWith("/12-12_SE3.json")) return new Response(shift(fixtureFile("electricity-2026-12-09.json"), 3));
    return siteFetch(input, init);
  };

  async function render(name: string, layout: unknown, now: string, fetch = siteFetch) {
    // Without a notes widget, notes for everyone go in the shared row. Leave them out there: the example stays easy to read.
    const shared = JSON.stringify(layout).includes('"notes"');
    const store = new MemoryStateStore({ ...emptyState(), ...state, notes: notes.filter((n) => shared || n.person) });
    const ctx = { config, now: new Date(now), store: new MemoryStore(), fetch, assets, state: store };
    const result = await renderDashboard(ctx, { layout });
    const problems = [...config.problems, ...result.layoutProblems];
    if (problems.length > 0) throw new Error(`${folder}${name}: ${problems.join("; ")}`);
    return { ...result, ctx };
  }
  async function draw(name: string, file: string, now: string, fetch = siteFetch) {
    const { codes, width, height } = await render(name, JSON.parse(readFileSync(file, "utf8")), now, fetch);
    writeFileSync(`${folder}boards/${name}.png`, await encodePreviewPng(codes, width, height, "panel"));
  }

  mkdirSync(`${folder}boards`, { recursive: true });
  // The three default wake times. The top of the page continues this board's band.
  for (const [time, now] of [
    ["06", "2026-12-10T05:00:00Z"],
    ["12", NOON],
    ["17", "2026-12-10T16:00:00Z"],
  ])
    await draw(`today-${time}`, "layouts/today.json", now);
  // One frame, by the day and the hour: Friday morning and Saturday. The rest of the time it is a photo.
  await draw("weekday", "layouts/today.json", "2026-12-11T05:00:00Z");
  await draw("weekend", "layouts/kitchen.json", "2026-12-12T08:00:00Z", weekendFetch);
  for (const [id, file] of LAYOUTS) if (id !== "today") await draw(id, file, NOON);

  // Only what is on the board: the page puts it on the photo, which is the same in every language.
  for (const { id, layout, now = NOON } of PHOTOS) {
    const { ctx } = await render(`photo-${id}`, layout, now);
    const { codes, width, height, cover } = await previewLayout(ctx, layout, true);
    writeFileSync(`${folder}boards/photo-${id}.png`, await encodePreviewPng(codes, width, height, "panel", cover));
  }

  rmSync(`${folder}widgets`, { recursive: true, force: true });
  mkdirSync(`${folder}widgets`, { recursive: true });
  for (const type of Object.keys(widgets) as WidgetType[]) {
    const { height = 230, ...options } = SAMPLES[type] ?? {};
    if (typeof options.text === "string") options.text = t("Shoes off, please");
    const layout = { margin: MARGIN, gap: 0, rows: [{ height, widgets: [{ type, ...options }] }] };
    const { x, y, w, h } = place(parseLayout(layout).layout!).placed[0].rect;
    const board = await render(type, layout, NOON);
    const codes = Uint8Array.from({ length: w * h }, (_, i) => board.codes[(y + Math.floor(i / w)) * board.width + x + (i % w)]);
    // A widget that only leaves room has nothing to show.
    if (codes.every((c) => c === Code.white)) continue;
    writeFileSync(`${folder}widgets/${type}.png`, await encodePreviewPng(codes, w, h, "panel"));
  }
  console.log(`${folder}boards, ${folder}widgets`);
}

/** The photo in the panel's colours, made as the editor makes it. */
async function drawPhoto({ id, edit, layout }: (typeof PHOTOS)[number]) {
  const jpeg = readFileSync(`fixtures/photos/${id}.jpg`);
  const { width, height } = pixelsOf(parseLayout(layout).layout!);
  const how = { ...PLAIN, ...edit };
  const { sx, sy, sw, sh } = crop(sizeOfJpeg(jpeg), width, height, how);
  const drawn = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${sx} ${sy} ${sw} ${sh}">
      <image href="data:image/jpeg;base64,${jpeg.toString("base64")}"/>
    </svg>`,
  ).render();
  mkdirSync("site/photos", { recursive: true });
  writeFileSync(`site/photos/${id}.png`, await encodePreviewPng(dither(drawn.pixels, width, height, how), width, height, "panel"));
  drawn.free();
  console.log(`site/photos/${id}.png`);
}

/** Width and height, from the frame header of a JPEG file. */
function sizeOfJpeg(jpeg: Buffer): { width: number; height: number } {
  for (let i = 2; i < jpeg.length; i += 2 + jpeg.readUInt16BE(i + 2)) {
    const marker = jpeg[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { width: jpeg.readUInt16BE(i + 7), height: jpeg.readUInt16BE(i + 5) };
  }
  throw new Error("Not a JPEG");
}

/** The layout files as they are, for the page to show next to the boards they draw. */
function writeLayouts() {
  const layouts = LAYOUTS.map(([id, file]) => {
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
    return { id, file, image: `boards/${id === "today" ? "today-12" : id}.png`, source, rows };
  });
  writeFileSync(
    "site/layouts.js",
    `// biome-ignore-all format: generated\n// Generated by scripts/site-images.ts from layouts/. Do not edit by hand.\nwindow.LAYOUTS = ${JSON.stringify(layouts, null, 2)};\n`,
  );
  console.log("site/layouts.js");
}
