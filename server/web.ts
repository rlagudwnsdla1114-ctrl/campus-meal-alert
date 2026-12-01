import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

export function requestAuthorization(req: IncomingMessage) {
  if (req.headers.authorization) return req.headers.authorization;
  const match = req.headers.cookie?.match(
    /(?:^|;\s*)campus_session=([A-Za-z0-9_-]{43})(?:;|$)/,
  );
  return match ? `Bearer ${match[1]}` : undefined;
}

export function sessionCookie(token: string, secure = false) {
  return `campus_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 2592000 : 0}${secure ? "; Secure" : ""}`;
}

const assets: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/privacy": ["privacy.html", "text/html; charset=utf-8"],
  "/terms": ["terms.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/app.js": ["dist/app.js", "text/javascript; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
};

export function serveWeb(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
) {
  const asset = assets[pathname];
  if (!asset || !["GET", "HEAD"].includes(req.method ?? "")) return false;
  // Google Identity Services requires this policy for HTTP localhost testing.
  const localOrigin = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(
    req.headers.host ?? "",
  );
  try {
    const bytes = readFileSync(new URL(`../web/${asset[0]}`, import.meta.url));
    res.writeHead(200, {
      "Content-Type": asset[1],
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": localOrigin
        ? "no-referrer-when-downgrade"
        : "strict-origin-when-cross-origin",
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com/gsi/; img-src 'self' data: https://*.googleusercontent.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
  } catch {
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(
      "PC 화면 준비가 필요합니다. 프로젝트에서 npm run build를 실행하세요.",
    );
  }
  return true;
}
