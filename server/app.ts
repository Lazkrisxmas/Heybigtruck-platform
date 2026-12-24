import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { config } from "./config.ts";
import { csrfGuard, loadUser } from "./lib/auth.ts";
import { errorHandler } from "./lib/http.ts";
import { authRouter } from "./routes/auth.ts";
import { customerRouter, publicRouter } from "./routes/customer.ts";
import { providerRouter } from "./routes/provider.ts";
import { adminRouter } from "./routes/admin.ts";
import { sharedRouter } from "./routes/shared.ts";
import { adminFreeRouter, freeRouter } from "./routes/freeTier.ts";
import { payLinkRouter } from "./routes/paylink.ts";
import { pool } from "./db.ts";
import { connectionCount } from "./lib/realtime.ts";
import { getSettings } from "./lib/settings.ts";
import { demoGate, publicSite } from "./lib/gate.ts";
import { waitlistAdmin, waitlistPublic } from "./routes/waitlist.ts";
import { earlAdmin, earlPublic } from "./routes/earl.ts";

export function createApp(opts: { apiLimit?: number; demoPassword?: string; publicHosts?: string } = {}) {
  const app = express();
  // LP12: Cloudflare Web Analytics (cookieless) is allowed only when its token is set.
  const cfa = process.env.CF_WEB_ANALYTICS_TOKEN ? { script: ["https://static.cloudflareinsights.com"], connect: ["https://cloudflareinsights.com"] } : { script: [], connect: [] };
  app.set("trust proxy", 1); // Replit / Cloudflare sit in front
  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "img-src": ["'self'", "data:", "blob:", "https://*.tile.openstreetmap.org"],
        "connect-src": ["'self'", ...cfa.connect, ...(config.isProd ? [] : ["ws:", "wss:"])],
        "script-src": ["'self'", ...cfa.script, ...(config.isProd ? [] : ["'unsafe-inline'"])],
        "style-src": ["'self'", "'unsafe-inline'"],
        "upgrade-insecure-requests": config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  // W8: on the public domain the server is only the waitlist site.
  app.use(publicSite(opts.publicHosts));
  app.get("/robots.txt", (req, res) => {
    const pub = (opts.publicHosts ?? process.env.PUBLIC_SITE_HOSTS ?? "").toLowerCase().split(",").map((h) => h.trim()).includes(req.hostname.toLowerCase());
    res.type("text/plain").send(pub ? "User-agent: *\nAllow: /\n" : "User-agent: *\nDisallow: /\n");
  });
  // LP2: one privacy notice. The waitlist's draft page now points to the formal notice.
  app.get("/waitlist/privacy", (_req, res) => res.redirect(301, "/policy/privacy"));
  // D1: demo password screen in front of everything (off when DEMO_PASSWORD is empty).
  app.use(demoGate(opts.demoPassword ?? process.env.DEMO_PASSWORD));

  app.get("/api/health", async (_req, res) => {
    const t = Date.now();
    await pool.query("SELECT 1");
    res.json({ ok: true, db_ms: Date.now() - t, live_connections: connectionCount(), env: config.appEnv });
  });
  app.get("/api/config", async (_req, res, next) => {
    try {
      const s = await getSettings();
      res.json({ appEnv: config.appEnv, demoMode: config.demoMode, features: { payments: s.payments_enabled, discounts: s.discounts_enabled, markup: s.markup_enabled,
        tripFee: s.trip_fee_enabled ? s.trip_fee_cents : 0, priceJumpPercent: s.price_jump_percent, requestHelp: s.request_help_enabled, pilotFreePlans: !s.subscriptions_enabled,
        subscriptions: s.subscriptions_enabled, extraServices: s.extra_services_enabled, smsAlerts: s.sms_alerts_enabled } });
    } catch (e) { next(e); }
  });

  // General API ceiling per IP (sign-in has its own, much lower limit).
  app.use("/api", rateLimit({ windowMs: 60_000, limit: opts.apiLimit ?? Number(process.env.API_RATE_LIMIT ?? 600), standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: "Too many requests. Slow down a little.", code: "rate_limited" } }));
  app.use("/api", csrfGuard, loadUser);
  app.use("/api/auth", authRouter);
  app.use("/api/public", publicRouter);
  app.use("/api/customer", freeRouter);
  app.use("/api/waitlist/earl", earlPublic); // Big Earl AI chat (AI1-AI12)
  app.use("/api/waitlist", waitlistPublic);
  app.use("/api/admin/earl", earlAdmin);
  app.use("/api/admin/waitlist", waitlistAdmin);
  app.use("/api/customer", customerRouter);
  app.use("/api/provider", providerRouter);
  app.use("/api/admin", adminFreeRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/pay", payLinkRouter);
  app.use("/api", sharedRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found", code: "not_found" }));
  app.use(errorHandler);
  return app;
}
