import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it } from "vitest";
import { FIXTURE_CONFIG, FIXTURE_NOW } from "../fixtures/index";
import { handleMcp } from "../src/agent/mcp";
import { type ToolContext, tools } from "../src/agent/tools";
import { parseConfig } from "../src/config";
import { MemoryStateStore } from "../src/state/state";

/**
 * The official MCP TypeScript client talking to handleMcp in-process: its
 * transport's fetch is pointed straight at the handler, so the client does a
 * real handshake and validates our answers against its own schemas.
 */
describe("MCP with the official client library", () => {
  it("connects, lists the tools and calls them", async () => {
    const state = new MemoryStateStore();
    const ctx: ToolContext = {
      config: parseConfig(FIXTURE_CONFIG),
      now: FIXTURE_NOW,
      state,
      boards: async () => [{ frame: "L", orientation: "portrait" }],
      refresh: async () => ({ changed: true, problems: [] }),
      tryLayout: async () => [],
    };
    const seen: string[] = [];
    const transport = new StreamableHTTPClientTransport(new URL("https://frame.example/mcp"), {
      fetch: async (input, init) => {
        const request = new Request(input as string | URL, init as RequestInit);
        seen.push(request.method);
        return handleMcp(request, () => ctx);
      },
    });
    const client = new Client({ name: "frame-test", version: "0.0.0" });
    await client.connect(transport);

    expect(client.getServerVersion()).toMatchObject({ name: "frame" });
    expect(client.getInstructions()).toMatch(/get_board/);

    const listed = await client.listTools();
    expect(listed.tools.map((t) => t.name)).toEqual(tools.map((t) => t.name));

    const added = await client.callTool({ name: "add_list_items", arguments: { items: ["Mjölk", "Ägg"] } });
    expect(added.isError).toBe(false);
    expect(added.structuredContent).toMatchObject({ list: "shopping", items: ["Mjölk", "Ägg"] });
    expect((await state.get()).lists.shopping.items).toEqual(["Mjölk", "Ägg"]);

    const refused = await client.callTool({ name: "add_note", arguments: { text: "x", person: "Olle" } });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toMatch(/Alva, Noah, Sam, Maja/);

    await expect(client.callTool({ name: "nope", arguments: {} })).rejects.toThrow();
    await client.close();
    expect(seen).toContain("POST");
  });
});
