import crypto from "node:crypto";
import express, { type Request, type Response, type NextFunction } from "express";
import rateLimit from "express-rate-limit";

/*
 * D1 demo password screen. When DEMO_PASSWORD is set, nothing in the app (pages, API, uploads)
 * is reachable until the visitor types the shared password once on this device.
 * Changing DEMO_PASSWORD signs everyone out of the gate.
 */
const COOKIE = "hbt_gate";
const OPEN = new Set(["/gate", "/api/health", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png", "/manifest.webmanifest"]);

/*
 * W8: the public waitlist page sits outside the demo lock. Only its own page, its API and the exact
 * script/style files its HTML loads are open; the app, its data and its other bundles stay locked.
 */
export const POLICY_PAGES = ["/policy/privacy", "/policy/terms", "/policy/disputes"];
// LP2: the formal policies are public too (linked from the landing page footer), served by their own small bundle (policy.html).
export const PUBLIC_PAGES = new Set(["/waitlist", "/waitlist/privacy", "/waitlist.html", "/policy.html", "/robots.txt", ...POLICY_PAGES]);
const publicAssets = new Set<string>();
export function allowPublicAssets(paths: string[]) { paths.forEach((p) => publicAssets.add(p)); }
// Font files are referenced from CSS, not from the HTML, and hold nothing private.
const FONT = /^\/assets\/[\w.-]+\.(woff2?|ttf)$/;
export const isPublicPath = (p: string) => PUBLIC_PAGES.has(p) || p.startsWith("/api/waitlist/") || publicAssets.has(p) || OPEN.has(p) || FONT.test(p);

/**
 * PUBLIC_SITE_HOSTS (e.g. "heybigtruck.com,www.heybigtruck.com"): on those hosts the server is ONLY the public
 * waitlist site. "/" shows the waitlist, and every app page, app API and admin path redirects to it.
 * The app itself keeps running on its own host (e.g. app.heybigtruck.com or the Replit URL).
 */
export function publicSite(hosts = process.env.PUBLIC_SITE_HOSTS ?? "") {
  const set = new Set(hosts.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));
  return (req: Request, res: Response, next: NextFunction) => {
    if (!set.size || !set.has(req.hostname.toLowerCase())) return next();
    if (req.path === "/") { req.url = "/waitlist" + req.url.slice(1); return next(); }
    if (isPublicPath(req.path) && req.path !== "/gate") return next();
    if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found", code: "not_found" });
    res.redirect(302, "/");
  };
}

const token = (pw: string) => crypto.createHmac("sha256", pw).update("hbt-gate-v1").digest("hex");
const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const page = (error = "", next = "/") => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex">
<meta name="theme-color" content="#0A1222"><link rel="icon" href="/icon.svg"><title>HeyBigTruck demo</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0A1222;color:#0A1222;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:16px}
form{background:#fff;border-radius:16px;padding:28px 22px;width:100%;max-width:380px;box-shadow:0 10px 40px rgba(0,0,0,.35)}
img{width:48px;height:48px}h1{font-size:24px;margin:10px 0 4px}p{margin:0 0 18px;color:#475569}
label{display:block;font-weight:600;margin-bottom:6px}input{width:100%;font-size:16px;padding:12px;border:1px solid #CBD5E1;border-radius:10px}
input:focus{outline:3px solid #2F6BFF;outline-offset:1px;border-color:#2F6BFF}
button{width:100%;margin-top:14px;min-height:48px;border:0;border-radius:10px;background:#F2A900;color:#0A1222;font-size:16px;font-weight:800;text-transform:uppercase;cursor:pointer}
.err{color:#B91C1C;font-weight:600;margin:10px 0 0}small{display:block;margin-top:14px;color:#64748B}
</style></head><body>
<form method="post" action="/gate">
<img src="/icon.svg" alt=""><h1>HeyBigTruck demo</h1><p>This test app is private. Enter the demo password to continue.</p>
<label for="pw">Demo password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
<input type="hidden" name="next" value="${next.replace(/[^\w\/\-?=&.%]/g, "")}">
${error ? `<p class="err" role="alert">${error}</p>` : ""}
<button type="submit">Open the app</button><small>You only need to do this once on each phone or computer.</small>
</form></body></html>`;

export function demoGate(password: string | undefined) {
  const router = express.Router();
  if (!password) return router; // gate off
  const good = token(password);

  router.post("/gate", rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false }),
    express.urlencoded({ extended: false, limit: "2kb" }), (req: Request, res: Response) => {
      const typed = typeof req.body?.password === "string" ? req.body.password : "";
      let next = typeof req.body?.next === "string" ? req.body.next : "/";
      if (!next.startsWith("/") || next.startsWith("//")) next = "/";
      if (!same(token(typed), good)) return res.status(401).type("html").send(page("That password didn't work. Try again.", next));
      res.cookie(COOKIE, good, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: 90 * 864e5, path: "/" });
      res.redirect(303, next);
    });

  router.use((req: Request, res: Response, next: NextFunction) => {
    if (OPEN.has(req.path) || isPublicPath(req.path)) return next();
    const c = req.cookies?.[COOKIE];
    if (typeof c === "string" && same(c, good)) return next();
    if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) return res.status(401).json({ error: "Enter the demo password first.", code: "demo_locked" });
    if (req.method !== "GET" && req.method !== "HEAD") return res.status(401).end();
    res.status(200).set("Cache-Control", "no-store").type("html").send(page("", req.originalUrl));
  });
  return router;
}
