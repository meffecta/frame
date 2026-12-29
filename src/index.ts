import { parseConfig } from "./config";
import { checkAuth, checkBearer, checkHttps, ONLY_HTTPS } from "./worker/auth";
import type { Env } from "./worker/frame-do";

export { FrameObject } from "./worker/frame-do";

/**
 * The door: checks credentials and hands over to the Durable Object, which does
 * all the work. Keep it that way: on the Free plan this code gets 10 ms of CPU.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const secure = checkHttps(request);
    if (secure) return secure;
    const { pathname } = new URL(request.url);
    if (pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(
        "e-paper frame backend. For the frame: /frame.bmp /settings.json /preview.png /status (Basic auth). To change what is on it: /editor (Basic auth, with a password of its own). For agents: /api /mcp (bearer token).\n",
      );
    }
    if (pathname === "/favicon.ico") return new Response(null, { status: 404 });

    const forAgents = pathname === "/mcp" || pathname === "/api" || pathname.startsWith("/api/");
    const refused = (forAgents ? checkBearer : checkAuth)(request, parseConfig(env));
    if (refused) return refused;
    if (!forAgents && fromElsewhere(request)) return new Response("Refused: this came from another site\n", { status: 403 });
    const page = pathname === "/editor" || (pathname.startsWith("/editor/") && !pathname.startsWith("/editor/api/"));
    return page ? editorPage(request, env) : app(env).fetch(request);
  },

  async scheduled(_controller, env) {
    await app(env).tick();
  },
} satisfies ExportedHandler<Env>;

/** Browsers send a remembered Basic login along with requests other sites make, so those may not change anything. */
function fromElsewhere(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return false;
  const origin = request.headers.get("Origin");
  return origin !== null && origin !== new URL(request.url).origin;
}

async function editorPage(request: Request, env: Env): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  const response = new Response(asset.body, asset);
  response.headers.set("Content-Security-Policy", "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'");
  response.headers.set("X-Content-Type-Options", "nosniff");
  for (const [name, value] of Object.entries(ONLY_HTTPS)) response.headers.set(name, value);
  return response;
}

function app(env: Env) {
  return env.FRAME.get(env.FRAME.idFromName("frame"));
}
