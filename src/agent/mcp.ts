import { callTool, INSTRUCTIONS, type ToolContext, toolSchemas } from "./tools";

/**
 * MCP over HTTP (POST /mcp), answering with plain JSON: no sessions, no
 * streams, nothing pushed from the server.
 *
 * Two generations of the protocol are answered:
 *  - 2025-11-25 and earlier: initialize, notifications/initialized, ping,
 *    tools/list, tools/call.
 *  - 2026-07-28 (stateless): server/discover instead of initialize, the
 *    MCP-Protocol-Version / Mcp-Method / Mcp-Name headers must agree with the
 *    body, and results carry resultType (and ttlMs/cacheScope on lists).
 */

const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const STATELESS = "2026-07-28";
const SUPPORTED = [STATELESS, ...LEGACY];
const SERVER = { name: "frame", version: "1.0.0" };
const VERSION_META = "io.modelcontextprotocol/protocolVersion";

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: { name?: unknown; arguments?: unknown; protocolVersion?: unknown; _meta?: Record<string, unknown> };
}

const reply = (id: RpcRequest["id"], result: unknown, status = 200) =>
  Response.json({ jsonrpc: "2.0", id: id ?? null, result }, { status });
const fail = (id: RpcRequest["id"], code: number, message: string, status = 200, data?: unknown) =>
  Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } }, { status });

export async function handleMcp(request: Request, ctx: () => ToolContext): Promise<Response> {
  if (request.method !== "POST") return new Response("This MCP endpoint only takes POST.\n", { status: 405, headers: { Allow: "POST" } });

  // A browser page on another site must not be able to drive the frame with a user's cached token.
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return fail(null, -32600, "Origin not allowed", 403);

  let msg: RpcRequest;
  try {
    msg = (await request.json()) as RpcRequest;
  } catch {
    return fail(null, -32700, "The body is not valid JSON", 400);
  }
  if (Array.isArray(msg) || typeof msg !== "object" || msg === null)
    return fail(null, -32600, "Send one JSON-RPC message per request", 400);
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg.id, -32600, "Not a JSON-RPC 2.0 request", 400);

  // Notifications (no id) are acknowledged and otherwise ignored.
  if (msg.id === undefined) return new Response(null, { status: 202 });

  const headerVersion = request.headers.get("MCP-Protocol-Version");
  const metaVersion = msg.params?._meta?.[VERSION_META];
  if (headerVersion && !SUPPORTED.includes(headerVersion)) {
    return fail(msg.id, -32022, `Unsupported protocol version ${headerVersion}`, 400, { supported: SUPPORTED });
  }
  const stateless = headerVersion === STATELESS || metaVersion === STATELESS;
  if (stateless) {
    if (headerVersion && typeof metaVersion === "string" && headerVersion !== metaVersion) {
      return fail(msg.id, -32020, "MCP-Protocol-Version header and body disagree", 400);
    }
    const headerMethod = request.headers.get("Mcp-Method");
    if (headerMethod && headerMethod !== msg.method) return fail(msg.id, -32020, "Mcp-Method header and body disagree", 400);
    const headerName = request.headers.get("Mcp-Name");
    if (msg.method === "tools/call" && headerName && headerName !== msg.params?.name) {
      return fail(msg.id, -32020, "Mcp-Name header and body disagree", 400);
    }
  }
  const complete = stateless ? { resultType: "complete" } : {};
  const cached = stateless ? { ttlMs: 3_600_000, cacheScope: "public" } : {};

  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return reply(msg.id, {
        protocolVersion: typeof asked === "string" && LEGACY.includes(asked) ? asked : LEGACY[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    case "server/discover":
      return reply(msg.id, {
        resultType: "complete",
        supportedVersions: SUPPORTED,
        capabilities: { tools: {} },
        _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
        instructions: INSTRUCTIONS,
        ttlMs: 3_600_000,
        cacheScope: "public",
      });
    case "ping":
      return reply(msg.id, {});
    case "tools/list":
      return reply(msg.id, {
        ...complete,
        ...cached,
        tools: toolSchemas().map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: t.readOnly, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const name = msg.params?.name;
      if (typeof name !== "string") return fail(msg.id, -32602, "tools/call needs params.name");
      console.log(JSON.stringify({ event: "tool", via: "mcp", tool: name })); // never the arguments
      const r = await callTool(name, msg.params?.arguments ?? {}, ctx());
      if (!r.ok && r.code === "unknown_tool") return fail(msg.id, -32602, r.error);
      const body = r.ok ? r.result : { error: r.error };
      return reply(msg.id, {
        ...complete,
        content: [{ type: "text", text: JSON.stringify(body) }],
        structuredContent: body,
        isError: !r.ok,
      });
    }
    default:
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
