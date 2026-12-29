import type { Config } from "../config";
import { MIN_PASSWORD_LENGTH } from "../device/settings";

/**
 * HTTP Basic auth, with two logins under one user name.
 *
 * The frame has FRAME_PASSWORD. The offline firmware supports Basic auth
 * natively (httpAuthUser / httpAuthPassword) but does not verify TLS
 * certificates, so whoever controls its network can get hold of that one. It
 * is therefore good for looking and nothing else. EDITOR_PASSWORD opens the
 * editor, and is refused where the frame asks, so that it cannot be put on the
 * frame by mistake.
 */
export function checkAuth(request: Request, config: Config): Response | undefined {
  const { pathname } = new URL(request.url);
  const length = `at least ${MIN_PASSWORD_LENGTH} characters`;
  if (pathname === "/editor" || pathname.startsWith("/editor/")) {
    if (!config.editorPassword) {
      return refuse(503, `EDITOR_PASSWORD is not set (${length}, and not the frame's password), so the editor is off.`);
    }
    return editorLogin(request, config) ? undefined : refuse(401, "Unauthorized", "frame editor");
  }
  const forFrame = pathname === "/frame.bmp" || pathname === "/settings.json";
  if (!config.auth) return refuse(503, `FRAME_PASSWORD is not set (${length}); refusing to serve calendar data.`);
  if (passwordUsed(request, config) || (!forFrame && editorLogin(request, config))) return undefined;
  return refuse(401, "Unauthorized", "frame");
}

function refuse(status: number, text: string, realm?: string): Response {
  const headers = new Headers(ONLY_HTTPS);
  if (realm) headers.set("WWW-Authenticate", `Basic realm="${realm}", charset="UTF-8"`);
  return new Response(`${text}\n`, { status, headers });
}

/** Tells a browser never to use http:// for this address again. */
export const ONLY_HTTPS = { "Strict-Transport-Security": "max-age=31536000" };

/** Over http:// the login can be read on the way, so nobody is asked for one there. Not on the computer it is developed on. */
export function checkHttps(request: Request): Response | undefined {
  const url = new URL(request.url);
  if (url.protocol !== "http:" || /^(localhost|[\d.]+|\[.*\])$|\.local$/.test(url.hostname)) return undefined;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Use https\n", { status: 403 });
  url.protocol = "https:";
  // The firmware sends its login along on this redirect and no other (docs/device.md).
  return new Response(null, { status: 301, headers: { Location: url.href } });
}

/** The password a request carries, if it has the right user name. */
function passwordOf(request: Request, { user }: Config): string | undefined {
  const m = /^Basic\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!m) return undefined;
  let decoded = "";
  try {
    decoded = atob(m[1]);
  } catch {}
  const sep = decoded.indexOf(":");
  return sep >= 0 && safeEqual(decoded.slice(0, sep), user) ? decoded.slice(sep + 1) : undefined;
}

/** Which of the frame's passwords a request carries. There are two while FRAME_NEW_PASSWORD is set. */
export function passwordUsed(request: Request, config: Config): "current" | "new" | undefined {
  const { auth } = config;
  const password = passwordOf(request, config);
  if (!auth || password === undefined) return undefined;
  if (auth.newPassword && safeEqual(password, auth.newPassword)) return "new";
  return safeEqual(password, auth.password) ? "current" : undefined;
}

function editorLogin(request: Request, config: Config): boolean {
  const password = passwordOf(request, config);
  return config.editorPassword !== undefined && password !== undefined && safeEqual(password, config.editorPassword);
}

/** Bearer token for /api and /mcp. Separate from both passwords on purpose. */
export function checkBearer(request: Request, config: Config): Response | undefined {
  const json = (error: string, status: number, headers?: Record<string, string>) =>
    Response.json({ ok: false, error }, { status, headers });
  if (!config.apiToken) return json("API_TOKEN is not set (at least 16 characters), so the agent API is off.", 503);
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (m && safeEqual(m[1].trim(), config.apiToken)) return undefined;
  return json("Send 'Authorization: Bearer <API_TOKEN>'.", 401, { "WWW-Authenticate": 'Bearer realm="frame"' });
}

function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}
