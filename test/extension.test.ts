import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { departures, departuresWidget } from "../examples/departures";
import { FIXTURE_CONFIG, FIXTURE_NOW, fixtureFetch } from "../fixtures/index";
import { loadNodeAssets } from "../scripts/node-assets";
import { parseConfig } from "../src/config";
import { Code } from "../src/device/spec";
import { defineWidget, type Widget } from "../src/kit/widget";
import { collect } from "../src/sources/collect";
import { MemoryStore } from "../src/store";

/**
 * Adding a component: what docs/extending.md promises. The registry is
 * extended with the example and with widgets that misbehave.
 */
const extra = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("../src/widgets/index", async (original) => {
  const real = await original<typeof import("../src/widgets/index")>();
  const { departuresWidget } = await import("../examples/departures");
  const { defineWidget } = await import("../src/kit/widget");
  const base = { group: "Other", description: "For the test.", row: { height: 200 } } as const;
  const throws = defineWidget({
    ...base,
    type: "throws",
    name: "Throws",
    render() {
      throw new Error("render went wrong");
    },
  });
  // Satori refuses this one: more than one child without display: flex.
  const unflexed = defineWidget({
    ...base,
    type: "unflexed",
    name: "Unflexed",
    render: () => ({
      type: "div",
      props: {
        children: [
          { type: "div", props: {} },
          { type: "div", props: {} },
        ],
      },
    }),
  });
  const widgets = [...real.widgets, departuresWidget, throws, unflexed];
  extra.list = widgets;
  return {
    ...real,
    widgets,
    widgetFor: (type: string) => {
      const w = widgets.find((w) => w.type === type);
      if (!w) throw new Error(`no widget called "${type}"`);
      return w;
    },
  };
});
const { renderDashboard } = await import("../src/pipeline");
const { parseLayout } = await import("../src/layout/schema");

const assets = loadNodeAssets();
const env = { ...FIXTURE_CONFIG, DEPARTURES_KEY: "a-secret-key" };
const answer = {
  departures: [
    { line: "4", to: "Harbour", time: "09:12", cancelled: false },
    { line: "17", to: "Airport", time: "09:20", cancelled: true },
  ],
};
/** Counts what is asked for, and answers transit.example itself. */
function world(vars: Record<string, string> = env) {
  const asked: string[] = [];
  const fetching: typeof fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    if (!url.startsWith("https://transit.example/")) return fixtureFetch(input, init);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer a-secret-key");
    return Response.json(answer);
  };
  return { asked, ctx: { config: parseConfig(vars), now: FIXTURE_NOW, store: new MemoryStore(), fetch: fetching, assets } };
}
const board = (...items: object[]) => ({
  rows: [
    ...items.map((w) => ({ height: 236, widgets: [w] })),
    { height: "fill", widgets: [{ type: "text", text: "Still here", size: 60 }] },
  ],
});

afterEach(() => vi.restoreAllMocks());

describe("a new widget with a source of its own", () => {
  it("is in the layout's schema as soon as it is in the list", () => {
    expect(extra.list).toContain(departuresWidget);
    expect(parseLayout(board({ type: "departures", stop: "Central" })).problems).toEqual([]);
    expect(parseLayout(board({ type: "departures" })).problems.join()).toMatch(/stop/);
  });

  it("is drawn with what the source loads", async () => {
    const { ctx, asked } = world();
    const r = await renderDashboard(ctx, { layout: board({ type: "departures", stop: "Central" }) });
    expect(r.layoutProblems).toEqual([]);
    expect(r.sources).toEqual({ 'departures {"stop":"Central"}': expect.objectContaining({ state: "ok" }) });
    // The cancelled one is red.
    expect(r.codes.includes(Code.red)).toBe(true);
    // Nothing else is on this board, so nothing else is asked for.
    expect(asked).toEqual(["https://transit.example/stops/Central"]);
  });

  it("asks once for the same thing, and once for each other thing", async () => {
    const { ctx, asked } = world();
    const stops = ["Central", "Central", "Harbour"].map((stop) => ({ type: "departures", stop }));
    const r = await renderDashboard(ctx, { layout: board(...stops) });
    expect(asked.sort()).toEqual(["https://transit.example/stops/Central", "https://transit.example/stops/Harbour"]);
    expect(Object.keys(r.sources)).toHaveLength(2);
  });

  it("says which setting is missing, without asking", async () => {
    const { ctx, asked } = world(FIXTURE_CONFIG);
    const r = await renderDashboard(ctx, { layout: board({ type: "departures", stop: "Central" }) });
    expect(Object.values(r.sources)).toEqual([{ state: "off", reason: "set DEPARTURES_KEY" }]);
    expect(asked).toEqual([]);
  });

  it("gives up on a source that does not answer", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ctx } = world();
    const answers = collect([departures({ stop: "Central" })], { ...ctx, fetch: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...(await answers).values()][0].status).toEqual({ state: "failed", error: "no answer within 10 s" });
    vi.useRealTimers();
  });
});

describe("a widget that fails", () => {
  it.each(["throws", "unflexed"])("leaves the rest of the board alone (%s)", async (type) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ctx } = world();
    const r = await renderDashboard(ctx, { layout: board({ type }) });
    expect(r.layoutProblems).toHaveLength(1);
    expect(r.layoutProblems[0]).toMatch(new RegExp(`^the ${type} widget failed: `));
    expect(log).toHaveBeenCalled();
    // The text in the last row is where it is when nothing has failed.
    const fine = await renderDashboard(ctx, { layout: board({ type: "space" }) });
    const lastRow = (codes: Uint8Array) => codes.slice(1200 * 330, 1200 * 1540);
    expect(Buffer.compare(lastRow(r.codes), lastRow(fine.codes))).toBe(0);
  });
});

it("docs/extending.md shows the example as it is", () => {
  const example = readFileSync("examples/departures.tsx", "utf8");
  const blocks = [...readFileSync("docs/extending.md", "utf8").matchAll(/```tsx\n([\s\S]*?)```/g)].map((m) => m[1]);
  const quoted = blocks.filter((b) => b.includes("departures"));
  expect(quoted).toHaveLength(2);
  for (const block of quoted) expect(example).toContain(block);
});

/** Not run: the types are what is tested. */
export function types(): Widget {
  return defineWidget({
    type: "typed",
    name: "Typed",
    group: "Other",
    description: "For the types.",
    row: { height: 100 },
    needs: () => ({ next: departures({ stop: "Central" }) }),
    uses: () => ({ later: departures({ stop: "Harbour" }) }),
    words: { en: { hello: "Hello" }, sv: { hello: "Hej" } },
    render({ data, t }) {
      const always: string = data.next[0].line;
      // @ts-expect-error what a widget can do without may not be there
      const maybe: string = data.later[0].line;
      // @ts-expect-error no such word
      const word: string = t.goodbye;
      return `${always}${maybe}${word}${t.hello}`;
    },
  });
}
