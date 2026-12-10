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
  const app = createApp();
  if (config.isProd) {
    const dist = path.join(root, "dist");
    if (!fs.existsSync(dist)) throw new Error("Run `npm run build` first.");
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  } else {
    const { createServer } = await import("vite");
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
