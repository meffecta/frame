import type { Config } from "../config";
import { MIN_PASSWORD_LENGTH } from "../device/settings";

/**
 * HTTP Basic auth. The offline firmware supports it natively (httpAuthUser /
 * httpAuthPassword), and browsers prompt for it on /preview.png. The firmware
 * does not verify TLS certificates, so this is the main thing keeping the
 * calendar contents private.
 */
export function checkAuth(request: Request, config: Config): Response | undefined {
  if (!config.auth) {
    return new Response(
      `FRAME_PASSWORD is not set, or shorter than ${MIN_PASSWORD_LENGTH} characters; refusing to serve calendar data.\n`,
      { status: 503 },
    );
  }
  if (passwordUsed(request, config)) return undefined;
  return new Response("Unauthorized\n", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="frame", charset="UTF-8"', ...ONLY_HTTPS },
  });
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

/** Which of the passwords a request carries. There are two while FRAME_NEW_PASSWORD is set. */
export function passwordUsed(request: Request, { auth }: Config): "current" | "new" | undefined {
  const m = /^Basic\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!auth || !m) return undefined;
  let decoded = "";
  try {
    decoded = atob(m[1]);
  } catch {}
  const sep = decoded.indexOf(":");
  if (sep < 0 || !safeEqual(decoded.slice(0, sep), auth.user)) return undefined;
  const password = decoded.slice(sep + 1);
  if (auth.newPassword && safeEqual(password, auth.newPassword)) return "new";
  return safeEqual(password, auth.password) ? "current" : undefined;
}

/** Bearer token for /api and /mcp. Separate from the frame's own password on purpose. */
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
