import path from "node:path";
import fs from "node:fs";
import express from "express";
import { fileURLToPath } from "node:url";
import { config } from "./config.ts";
import { createApp } from "./app.ts";
import { migrate } from "./migrate.ts";
import { startSweeper } from "./lib/dispatch.ts";
import { startPurger } from "./lib/privacy.ts";
import { startVerificationSweeper } from "./lib/verify.ts";
import { errorHandler } from "./lib/http.ts";
import { one } from "./db.ts";
import { allowPublicAssets, POLICY_PAGES } from "./lib/gate.ts";
import { demoModel, seedEarlCards, setEarlModel } from "./lib/earl.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

async function main() {
  if (config.isProd && config.demoMode && !process.env.DEMO_PASSWORD) {
    // Safety lock: a published demo shows the sign-in picker (including the Owner admin), so it must sit behind a password.
    throw new Error("Set the DEMO_PASSWORD secret before publishing the demo app. Refusing to start.");
  }
  await migrate();
  if (config.appEnv === "demo") {
    const any = await one("SELECT 1 FROM users LIMIT 1");
    if (!any) { const { seed } = await import("./seed.ts"); await seed(); console.log("Loaded demo data"); }
  }
  await seedEarlCards(); // Big Earl's starter cards; adds new seed cards only, never overwrites Kris's edits
  if (process.env.EARL_DEMO_MODEL === "1") {
    // Offline stand-in so the chat can be tried without an AI key. Never in the live app.
    if (config.appEnv === "live") throw new Error("EARL_DEMO_MODEL is not allowed when APP_ENV=live. Refusing to start.");
    setEarlModel(demoModel);
    console.log("Big Earl: offline demo answers (no AI connected)");
  }
  const app = createApp();
  if (config.isProd) {
    const dist = path.join(root, "dist");
    if (!fs.existsSync(dist)) throw new Error("Run `npm run build` first.");
    // W8: the waitlist page and exactly the files its HTML loads are public; everything else stays behind the demo lock.
    const wl = path.join(dist, "waitlist.html");
    if (!fs.existsSync(wl)) throw new Error("dist/waitlist.html is missing. Run `npm run build`.");
    const pol = path.join(dist, "policy.html");
    if (!fs.existsSync(pol)) throw new Error("dist/policy.html is missing. Run `npm run build`.");
    for (const f of [wl, pol]) allowPublicAssets([...fs.readFileSync(f, "utf8").matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]));
    allowPublicAssets(fs.readdirSync(path.join(dist, "landing")).map((f) => "/landing/" + f).concat(["/brand/logo-colour-on-white.png", "/brand/logo-white-on-black.png"]));
    app.get("/waitlist", (_req, res) => res.set("Cache-Control", "no-cache").sendFile(wl));
    app.get(POLICY_PAGES, (_req, res) => res.set("Cache-Control", "no-cache").sendFile(pol));
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  } else {
    const { createServer } = await import("vite");
    app.use((req, _res, next) => { if (req.path === "/waitlist") req.url = "/waitlist.html"; else if (POLICY_PAGES.includes(req.path)) req.url = "/policy.html"; next(); });
    const vite = await createServer({ root: path.join(root, "client"), configFile: path.join(root, "vite.config.ts"), server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  }
  app.use(errorHandler);
  startSweeper();
  startPurger(); // L3: 90-day deletion of phone GPS and device IDs
  startVerificationSweeper();
  app.listen(config.port, "0.0.0.0", () => console.log(`HeyBigTruck (${config.appEnv}${config.demoMode ? ", demo mode" : ""}) on :${config.port}`));
}
main().catch((e) => { console.error(e); process.exit(1); });
