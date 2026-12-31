import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, fixtureConfig } from "../fixtures/index";
import { parseAccess } from "../src/access";
import { handleApi, openApi } from "../src/agent/http";
import { handleMcp } from "../src/agent/mcp";
import { callTool, type ToolContext, tools } from "../src/agent/tools";
import { newFrame } from "../src/frames";
import { emptyState, MemoryStateStore } from "../src/state/state";
import { checkBearer } from "../src/worker/auth";

const config = fixtureConfig();
const KITCHEN = { name: "kitchen", frame: "L", orientation: "portrait", way: "portrait", layout: "portrait" } as const;

function world() {
  const state = new MemoryStateStore({ ...emptyState(), frames: { kitchen: newFrame("L") } });
  const calls = { refresh: 0, tried: [] as unknown[] };
  const ctx: ToolContext = {
    config,
    now: FIXTURE_NOW,
    state,
    boards: async () => [KITCHEN],
    refresh: async () => {
      calls.refresh++;
      return { changed: true, problems: [] };
    },
    tryLayout: async (layout) => {
      calls.tried.push(layout);
      return [];
    },
  };
  return { ctx, state, calls };
}

describe("tools", () => {
  it("get_board says what day it is, who lives here and what the layout shows", async () => {
    const { ctx } = world();
    const r = await callTool("get_board", {}, ctx);
    expect(r).toMatchObject({
      ok: true,
      result: {
        today: "2026-12-09",
        people: ["Alva", "Noah", "Sam", "Maja"],
        notes: [],
        frames: [{ frame: "kitchen", model: "OpenPaper L", orientation: "portrait", shows: "Family" }],
        nextWake: "2026-12-09T11:00:00.000Z",
      },
    });
  });

  it("add_note stores the note, redraws and says when the frame shows it", async () => {
    const { ctx, state, calls } = world();
    const r = await callTool("add_note", { text: "Ring farmor", person: "maja" }, ctx);
    expect(r).toMatchObject({
      ok: true,
      result: { note: { id: "n1", person: "Maja" }, frame: { imageChanged: true, nextWake: "2026-12-09T11:00:00.000Z" } },
    });
    expect(r.ok && (r.result.frame as { note: string }).note).toMatch(/12:00/);
    expect((await state.get()).notes).toHaveLength(1);
    expect(calls.refresh).toBe(1);
  });

  it("rejects bad input with a message the caller can act on", async () => {
    const { ctx, calls } = world();
    expect(await callTool("add_note", { text: "x", person: "Olle" }, ctx)).toMatchObject({
      ok: false,
      code: "failed",
      error: expect.stringMatching(/Alva, Noah, Sam, Maja/),
    });
    expect(await callTool("add_note", { text: "x", until: "next friday" }, ctx)).toMatchObject({
      ok: false,
      code: "invalid_input",
      error: expect.stringMatching(/until/),
    });
    expect(await callTool("add_note", { text: "x", colour: "red" }, ctx)).toMatchObject({ ok: false, code: "invalid_input" });
    expect(await callTool("remove_note", { id: "n9" }, ctx)).toMatchObject({ ok: false, code: "failed" });
    expect(await callTool("launch", {}, ctx)).toMatchObject({ ok: false, code: "unknown_tool" });
    expect(calls.refresh).toBe(0);
  });

  it("warns when the layout does not show what was saved", async () => {
    const { ctx } = world();
    const meals = await callTool("set_meals", { meals: [{ date: "2026-12-10", text: "Tacos" }] }, ctx);
    expect(meals.ok && (meals.result.frame as { warning?: string }).warning).toMatch(/no "meals" widget/);
    const note = await callTool("add_note", { text: "Vattna" }, ctx);
    expect(note.ok && (note.result.frame as { warning?: string }).warning).toBeUndefined();
  });

  it("set_layout validates, checks the fit and test-renders before storing", async () => {
    const { ctx, state, calls } = world();
    expect(await callTool("set_layout", { layout: { rows: [{ height: 100, widgets: [{ type: "clock" }] }] } }, ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/not valid/),
    });
    const tall = {
      rows: [
        { height: 1600, widgets: [{ type: "people" }] },
        { height: 400, widgets: [{ type: "notes" }] },
      ],
    };
    expect(await callTool("set_layout", { layout: tall }, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(/too tall/) });
    expect(calls.tried).toEqual([]);
    expect((await state.get()).layouts).toEqual({});

    const good = { name: "Mine", rows: [{ height: "fill", widgets: [{ type: "people" }] }] };
    expect(await callTool("set_layout", { layout: good }, ctx)).toMatchObject({ ok: true });
    expect(calls.tried).toEqual([good]);
    expect(await callTool("get_layout", { layout: "mine" }, ctx)).toMatchObject({ result: { custom: true, layout: { name: "Mine" } } });
    expect(await callTool("get_layout", {}, ctx)).toMatchObject({ ok: true, result: { id: "portrait", standard: true, custom: false } });
    expect(await callTool("set_layout", { layout: { rows: good.rows } }, ctx)).toMatchObject({
      ok: false,
      error: "Give the layout a name",
    });
  });

  const named = (name: string, more: object = {}) => ({ name, rows: [{ height: "fill", widgets: [{ type: "people" }] }], ...more });

  it("adds a layout under a new name, and changes the one that has it", async () => {
    const { ctx, state } = world();
    expect(await callTool("set_layout", { layout: named("Morning") }, ctx)).toMatchObject({
      result: { id: "morning", added: true, frame: { warning: expect.stringMatching(/no frame shows this layout\. Use set_schedule/) } },
    });
    expect(await callTool("set_layout", { layout: named("Something else"), name: "MORNING" }, ctx)).toMatchObject({
      result: { id: "morning", added: false },
    });
    // By its id, it can be given another name.
    await callTool("set_layout", { layout: named("Early"), name: "morning" }, ctx);
    expect((await state.get()).layouts).toMatchObject({ morning: { name: "Early" } });
    // The one that is shown now is changed the same way.
    expect(await callTool("set_layout", { layout: named("Ours"), name: "portrait" }, ctx)).toMatchObject({
      result: { id: "portrait", added: false, frame: { nextWake: expect.any(String) } },
    });
    expect(await callTool("get_layout", {}, ctx)).toMatchObject({ result: { custom: true, layout: { name: "Ours" } } });
    await callTool("remove_layout", { layout: "Ours" }, ctx);
    expect(await callTool("get_layout", {}, ctx)).toMatchObject({ result: { custom: false } });
  });

  it("asks which layout is meant when several have the name", async () => {
    const { ctx } = world();
    expect(await callTool("get_layout", { layout: "family" }, ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Several.*portrait \(Family, for OpenPaper L, portrait\); landscape/),
    });
    expect(await callTool("get_layout", { layout: "landscape" }, ctx)).toMatchObject({ result: { panel: { width: 1600, height: 1200 } } });
    expect(await callTool("get_layout", { layout: "Attic" }, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(/No layout/) });
  });

  it("chooses what a frame shows by the day, the hour and how it stands", async () => {
    const { ctx, state } = world();
    for (const l of [named("Morning"), named("Weekend"), named("Wide", { orientation: "landscape" })])
      await callTool("set_layout", { layout: l }, ctx);
    const times = [
      { layout: "Morning", days: [1, 2, 3, 4, 5], from: "05:00", to: "12:00" },
      { layout: "weekend", days: [6, 7], from: "05:00", to: "23:00" },
    ];
    expect(await callTool("set_schedule", { times }, ctx)).toMatchObject({ ok: true });
    // By name, of those made for how it stands.
    expect(await callTool("set_schedule", { orientation: "landscape-over", always: "Family" }, ctx)).toMatchObject({ ok: true });
    expect((await state.get()).frames.kitchen.shows).toEqual({
      portrait: {
        always: "portrait",
        times: [times[0], { ...times[1], layout: "weekend" }].map((t, i) => (i ? t : { ...t, layout: "morning" })),
      },
      "landscape-over": { always: "landscape", times: [] },
    });
    expect(await callTool("get_board", {}, ctx)).toMatchObject({
      result: {
        layouts: expect.arrayContaining([{ id: "morning", name: "Morning", madeFor: "OpenPaper L, portrait" }]),
        frames: [
          {
            shows: "Family",
            schedule: {
              portrait: {
                always: "Family",
                times: [
                  { when: "weekdays 05:00–12:00", layout: "Morning" },
                  { when: "weekends 05:00–23:00", layout: "Weekend" },
                ],
              },
              "portrait-over": "the same as portrait",
              "landscape-over": { always: "Family", times: [] },
            },
          },
        ],
      },
    });
    expect(await callTool("remove_layout", { layout: "Morning" }, ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/kitchen/),
    });
    for (const [input, error] of [
      [{ times: [times[0], { layout: "Weekend", from: "11:00", to: "13:00" }] }, /overlap/],
      [{ times: [{ layout: "Morning", from: "5", to: "12:00" }] }, /like 17:00/],
      [{ always: "Wide" }, /another way to stand/],
      [{ always: "Attic" }, /No layout/],
      [{ frame: "attic", always: "Morning" }, /No frame/],
    ] as const)
      expect(await callTool("set_schedule", input, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(error) });
    // Nothing: back to the standard one.
    await callTool("set_schedule", {}, ctx);
    expect(Object.keys((await state.get()).frames.kitchen.shows)).toEqual(["landscape-over"]);
  });

  it("add_note takes what comes back, and who take turns", async () => {
    const { ctx, state } = world();
    const repeat = { from: "2026-12-10", every: 2, unit: "week" };
    expect(await callTool("add_note", { text: "Sopor", repeat, turns: ["alva", "Noah"] }, ctx)).toMatchObject({ ok: true });
    expect((await state.get()).notes).toEqual([{ id: "n1", text: "Sopor", repeat, turns: ["Alva", "Noah"] }]);
    for (const wrong of [
      { turns: ["Alva", "Noah"] },
      { repeat, turns: ["Alva", "Noah"], person: "Sam" },
      { repeat, turns: ["Alva", "Nobody"] },
    ])
      expect(await callTool("add_note", { text: "Sopor", ...wrong }, ctx)).toMatchObject({ ok: false });
  });

  it("says that a countdown is not drawn where the board is set to another occasion", async () => {
    const { ctx } = world();
    const rows = (own: object) => ({ name: "Family", rows: [{ height: "fill", widgets: [{ type: "countdown", ...own }] }] });
    const add = () => callTool("set_countdown", { title: "Sportlov", date: "2027-03-01" }, ctx);
    expect(await callTool("set_layout", { layout: rows({ occasion: "julafton" }) }, ctx)).toMatchObject({ ok: true });
    expect(await add()).toMatchObject({ result: { frame: { warning: expect.stringMatching(/not drawn/) } } });
    for (const own of [{}, { occasion: "sportlov" }]) {
      expect(await callTool("set_layout", { layout: rows(own) }, ctx)).toMatchObject({ ok: true });
      expect(await add()).not.toHaveProperty("result.frame.warning");
    }
  });

  describe("with several frames", () => {
    const several = () => {
      const w = world();
      const frames = { kitchen: newFrame("L"), bedroom: { ...newFrame("L"), label: "Sovrummet" }, hall: newFrame("7") };
      const state = new MemoryStateStore({ ...emptyState(), frames });
      const boards = async () => [
        { name: "hall", frame: "7", orientation: "landscape", way: "landscape", layout: "7-landscape" } as const,
        KITCHEN,
      ];
      return { ...w, state, ctx: { ...w.ctx, state, boards } };
    };
    const list = { name: "Family", rows: [{ height: "fill", widgets: [{ type: "list" }] }] };

    it("asks which one is meant, and knows them by both their names", async () => {
      const { ctx, state } = several();
      const which = { ok: false, error: "Say which frame. Frames: kitchen, bedroom (Sovrummet), hall" };
      expect(await callTool("get_layout", {}, ctx)).toMatchObject(which);
      expect(await callTool("set_schedule", { always: "Family" }, ctx)).toMatchObject(which);
      expect(await callTool("get_layout", { frame: "attic" }, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(/No frame/) });
      expect(await callTool("get_layout", { frame: "hall" }, ctx)).toMatchObject({
        result: { id: "7-landscape", panel: { width: 1000, height: 600 } },
      });
      // It has not called, so there is nothing it shows now.
      expect(await callTool("get_layout", { frame: "bedroom" }, ctx)).toMatchObject({
        ok: false,
        error: expect.stringMatching(/not called/),
      });
      expect(await callTool("set_schedule", { frame: "sovrummet", always: "Family" }, ctx)).toMatchObject({ ok: true });
      const { frames } = await state.get();
      expect(Object.values(frames).map((f) => f.shows)).toEqual([{}, { portrait: { always: "portrait", times: [] } }, {}]);
    });

    it("does not put a layout on a frame it is not made for", async () => {
      const { ctx } = several();
      await callTool("set_layout", { layout: named("Small", { frame: "7", orientation: "landscape" }) }, ctx);
      expect(await callTool("set_schedule", { frame: "hall", always: "Small" }, ctx)).toMatchObject({ ok: true });
      expect(await callTool("set_schedule", { frame: "kitchen", always: "Small" }, ctx)).toMatchObject({
        ok: false,
        error: expect.stringMatching(/made for another kind of frame/),
      });
    });

    it("looks at all that are in use before it says something is not drawn", async () => {
      const { ctx } = several();
      const add = () => callTool("add_list_items", { items: ["Milk"] }, ctx);
      expect(await add()).toMatchObject({ result: { frame: { warning: expect.stringMatching(/not drawn/) } } });
      await callTool("set_layout", { layout: { ...list, frame: "7", orientation: "landscape" } }, ctx);
      expect(await add()).not.toHaveProperty("result.frame.warning");
    });
  });

  it("never gives agents a calendar's address", async () => {
    const { ctx } = world();
    for (const name of ["get_board", "get_layout"])
      expect(JSON.stringify(await callTool(name, {}, ctx))).not.toMatch(/\.ics|fixture\.invalid/);
  });

  it("a layout that cannot be drawn is not stored", async () => {
    const { ctx, state } = world();
    ctx.tryLayout = async () => ["boom"];
    const r = await callTool("set_layout", { layout: { rows: [{ height: "fill", widgets: [{ type: "people" }] }] } }, ctx);
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/boom/) });
    expect((await state.get()).layouts).toEqual({});
  });
});

describe("HTTP API", () => {
  const url = (path: string) => new URL(`https://frame.example${path}`);
  const post = (path: string, body?: unknown) =>
    new Request(url(path), { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

  it("lists the tools and describes them as OpenAPI", async () => {
    const { ctx } = world();
    const index = (await (await handleApi(new Request(url("/api")), url("/api"), () => ctx)).json()) as { tools: { name: string }[] };
    expect(index.tools.map((t) => t.name)).toEqual(tools.map((t) => t.name));
    const doc = openApi("https://frame.example") as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths)).toContain("/api/tools/add_note");
  });

  it("runs a tool from a JSON body and maps failures to status codes", async () => {
    const { ctx } = world();
    const call = (path: string, body?: unknown) => handleApi(post(path, body), url(path), () => ctx);
    const ok = await call("/api/tools/add_list_items", { items: ["Mjölk"] });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, list: "shopping", items: ["Mjölk"] });
    expect((await call("/api/tools/get_board")).status).toBe(200);
    expect((await call("/api/tools/add_note", {})).status).toBe(400);
    expect((await call("/api/tools/remove_note", { id: "n9" })).status).toBe(422);
    expect((await call("/api/tools/nope", {})).status).toBe(404);
    expect((await handleApi(new Request(url("/api/tools/get_board")), url("/api/tools/get_board"), () => ctx)).status).toBe(405);
    const bad = await handleApi(
      new Request(url("/api/tools/add_note"), { method: "POST", body: "{" }),
      url("/api/tools/add_note"),
      () => ctx,
    );
    expect(bad.status).toBe(400);
  });
});

describe("MCP", () => {
  const rpc = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("https://frame.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const result = async (res: Response) => (await res.json()) as { result?: Record<string, unknown>; error?: { code: number } };

  it("answers the 2025-11-25 handshake, lists tools and calls one", async () => {
    const { ctx, state } = world();
    const init = await result(
      await handleMcp(
        rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {} } }),
        () => ctx,
      ),
    );
    expect(init.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "frame" } });
    expect((await handleMcp(rpc({ jsonrpc: "2.0", method: "notifications/initialized" }), () => ctx)).status).toBe(202);
    expect((await result(await handleMcp(rpc({ jsonrpc: "2.0", id: 2, method: "ping" }), () => ctx))).result).toEqual({});

    const list = await result(await handleMcp(rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" }), () => ctx));
    const listed = list.result!.tools as { name: string; inputSchema: { type: string } }[];
    expect(listed.map((t) => t.name)).toEqual(tools.map((t) => t.name));
    expect(listed.every((t) => t.inputSchema.type === "object")).toBe(true);

    const call = await result(
      await handleMcp(
        rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "add_note", arguments: { text: "Vattna blommorna" } } }),
        () => ctx,
      ),
    );
    expect(call.result).toMatchObject({ isError: false, structuredContent: { note: { id: "n1" } } });
    expect((await state.get()).notes).toHaveLength(1);
  });

  it("reports tool failures as results and unknown tools as protocol errors", async () => {
    const { ctx } = world();
    const failed = await result(
      await handleMcp(
        rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "remove_note", arguments: { id: "n9" } } }),
        () => ctx,
      ),
    );
    expect(failed.result).toMatchObject({ isError: true });
    const unknown = await result(
      await handleMcp(rpc({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "nope" } }), () => ctx),
    );
    expect(unknown.error?.code).toBe(-32602);
    expect((await result(await handleMcp(rpc({ jsonrpc: "2.0", id: 3, method: "resources/list" }), () => ctx))).error?.code).toBe(-32601);
  });

  it("answers stateless 2026-07-28 requests and checks that headers match the body", async () => {
    const { ctx } = world();
    const meta = { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } };
    const h = { "MCP-Protocol-Version": "2026-07-28" };
    const discover = await result(
      await handleMcp(
        rpc({ jsonrpc: "2.0", id: 1, method: "server/discover", params: meta }, { ...h, "Mcp-Method": "server/discover" }),
        () => ctx,
      ),
    );
    expect(discover.result).toMatchObject({
      resultType: "complete",
      supportedVersions: expect.arrayContaining(["2026-07-28", "2025-11-25"]),
    });
    const list = await result(
      await handleMcp(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: meta }, { ...h, "Mcp-Method": "tools/list" }), () => ctx),
    );
    expect(list.result).toMatchObject({ resultType: "complete", ttlMs: expect.any(Number), cacheScope: "public" });

    const mismatch = await handleMcp(
      rpc({ jsonrpc: "2.0", id: 3, method: "tools/list", params: meta }, { ...h, "Mcp-Method": "tools/call" }),
      () => ctx,
    );
    expect(mismatch.status).toBe(400);
    expect((await result(mismatch)).error?.code).toBe(-32020);
    const wrongName = await handleMcp(
      rpc(
        { jsonrpc: "2.0", id: 4, method: "tools/call", params: { ...meta, name: "get_board" } },
        { ...h, "Mcp-Method": "tools/call", "Mcp-Name": "add_note" },
      ),
      () => ctx,
    );
    expect(wrongName.status).toBe(400);
    const unsupported = await handleMcp(
      rpc({ jsonrpc: "2.0", id: 5, method: "tools/list" }, { "MCP-Protocol-Version": "1999-01-01" }),
      () => ctx,
    );
    expect(unsupported.status).toBe(400);
    expect((await result(unsupported)).error?.code).toBe(-32022);
  });

  it("refuses GET, other origins and malformed bodies", async () => {
    const { ctx } = world();
    expect((await handleMcp(new Request("https://frame.example/mcp"), () => ctx)).status).toBe(405);
    expect((await handleMcp(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { Origin: "https://evil.example" }), () => ctx)).status).toBe(
      403,
    );
    expect((await handleMcp(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { Origin: "https://frame.example" }), () => ctx)).status).toBe(
      200,
    );
    expect((await handleMcp(rpc([{ jsonrpc: "2.0", id: 1, method: "ping" }]), () => ctx)).status).toBe(400);
  });
});

describe("checkBearer", () => {
  const req = (auth?: string) => new Request("https://x/api", { headers: auth ? { Authorization: auth } : {} });

  it("is off until API_TOKEN is set, and a short token does not count", () => {
    expect(checkBearer(req("Bearer x"), parseAccess({}))?.status).toBe(503);
    expect(checkBearer(req("Bearer short"), parseAccess({ API_TOKEN: "short" }))?.status).toBe(503);
  });

  it("accepts only the token, never the frame's Basic password", () => {
    const withBoth = parseAccess({ API_TOKEN: "0123456789abcdef0123", FRAME_PASSWORD: "frame-password" });
    expect(checkBearer(req(), withBoth)?.status).toBe(401);
    expect(checkBearer(req(`Basic ${btoa("frame:frame-password")}`), withBoth)?.status).toBe(401);
    expect(checkBearer(req("Bearer frame-password"), withBoth)?.status).toBe(401);
    expect(checkBearer(req("Bearer 0123456789abcdef0123"), withBoth)).toBeUndefined();
  });
});
