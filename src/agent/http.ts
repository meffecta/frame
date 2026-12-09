import { callTool, INSTRUCTIONS, type ToolContext, toolSchemas } from "./tools";

/**
 * The plain HTTP face of the tools:
 *   GET  /api                  what there is, with input schemas
 *   GET  /api/openapi.json     the same as OpenAPI 3.1
 *   POST /api/tools/<name>     run a tool; the JSON body is its input
 * The caller has already checked the bearer token.
 */
export async function handleApi(request: Request, url: URL, ctx: () => ToolContext): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");
  if (request.method === "GET" && path === "/api") {
    return Response.json({
      name: "frame",
      about: INSTRUCTIONS,
      call: "POST /api/tools/<name> with the tool's input as a JSON body and 'Authorization: Bearer <API_TOKEN>'.",
      openapi: `${url.origin}/api/openapi.json`,
      mcp: `${url.origin}/mcp`,
      tools: toolSchemas(),
    });
  }
  if (request.method === "GET" && path === "/api/openapi.json") return Response.json(openApi(url.origin));

  const m = /^\/api\/tools\/([a-z_]+)$/.exec(path);
  if (!m) return Response.json({ ok: false, error: "Not found. See GET /api." }, { status: 404 });
  if (request.method !== "POST") return Response.json({ ok: false, error: "Use POST." }, { status: 405, headers: { Allow: "POST" } });

  let body: unknown = {};
  const text = await request.text();
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      return Response.json({ ok: false, error: "The body is not valid JSON." }, { status: 400 });
    }
  }
  console.log(JSON.stringify({ event: "tool", via: "http", tool: m[1] })); // never the arguments
  const r = await callTool(m[1], body, ctx());
  if (r.ok) return Response.json({ ok: true, ...r.result });
  return Response.json({ ok: false, error: r.error }, { status: r.code === "unknown_tool" ? 404 : r.code === "invalid_input" ? 400 : 422 });
}

export function openApi(origin: string): Record<string, unknown> {
  const paths: Record<string, unknown> = {};
  for (const t of toolSchemas()) {
    paths[`/api/tools/${t.name}`] = {
      post: {
        operationId: t.name,
        summary: t.description,
        requestBody: { required: true, content: { "application/json": { schema: t.inputSchema } } },
        responses: {
          "200": {
            description: "Done. The body has ok: true and the tool's result.",
            content: { "application/json": { schema: { type: "object" } } },
          },
          "400": { description: "The input was not valid; error says what to change." },
          "401": { description: "Missing or wrong bearer token." },
          "422": { description: "The input was valid but could not be applied; error says why." },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Frame", version: "1.0.0", description: INSTRUCTIONS },
    servers: [{ url: origin }],
    security: [{ bearer: [] }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
    paths,
  };
}
