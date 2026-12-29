import { parseConfig } from "./config";
import { checkAuth, checkBearer } from "./worker/auth";
import type { Env } from "./worker/frame-do";

export { FrameObject } from "./worker/frame-do";

/**
 * The door: checks credentials and hands over to the Durable Object, which does
 * all the work. Keep it that way: on the Free plan this code gets 10 ms of CPU.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(
        "e-paper frame backend. For the frame: /frame.bmp /settings.json /preview.png /status (Basic auth). For agents: /api /mcp (bearer token).\n",
      );
    }
    if (pathname === "/favicon.ico") return new Response(null, { status: 404 });

    const forAgents = pathname === "/mcp" || pathname === "/api" || pathname.startsWith("/api/");
    const refused = (forAgents ? checkBearer : checkAuth)(request, parseConfig(env));
    return refused ?? app(env).fetch(request);
  },

  async scheduled(_controller, env) {
    await app(env).tick();
  },
} satisfies ExportedHandler<Env>;

function app(env: Env) {
  return env.FRAME.get(env.FRAME.idFromName("frame"));
}
