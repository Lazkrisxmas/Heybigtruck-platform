/** Batch 2: VIN decoder and recall check (public NHTSA data, no login), against a fake NHTSA server. */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.AUTH_RATE_LIMIT = "10000";
process.env.API_RATE_LIMIT = "100000";
process.env.UPLOAD_DIR = "uploads-test";
process.env.DATABASE_URL ??= "postgres://hbt:hbt@localhost:5432/heybigtruck_test";

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { startFakeNhtsa } from "./fixtures-nhtsa.ts";

const fake = await startFakeNhtsa();
process.env.NHTSA_VPIC_URL = fake.url + "/api";
process.env.NHTSA_API_URL = fake.url;
const { createApp } = await import("../server/app.ts");
const { migrate } = await import("../server/migrate.ts");
const { seed } = await import("../server/seed.ts");
const { pool, q } = await import("../server/db.ts");

const app = createApp();
const H = { "x-hbt": "1" };
let seq = 9500;
async function customer() {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: `(682) 555-${String(seq++).padStart(4, "0")}`, name: "VIN Tester" }).expect(200);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  return a;
}

before(async () => { await migrate(false); await seed(); await q("DELETE FROM public_data_cache"); });
after(async () => { fake.close(); await pool.end(); });

test("VIN lookup decodes year, make, model and engine, and caches the answer", async () => {
  const c = await customer();
  const v = await c.get("/api/customer/vin/1fujgldr0clbp8834").expect(200);
  assert.equal(v.body.year, 2012);
  assert.equal(v.body.make, "Freightliner");
  assert.equal(v.body.model, "Cascadia");
  assert.match(v.body.engine, /DD15/);
  assert.equal(v.body.warning, null);
  const before = fake.hits();
  await c.get("/api/customer/vin/1FUJGLDR0CLBP8834").expect(200);
  assert.equal(fake.hits(), before, "second lookup comes from the cache");
  await c.get("/api/customer/vin/NOTAVIN").expect(400);
  const bad = await c.get("/api/customer/vin/1FUJGLDR0CLBP8899").expect(422);
  assert.equal(bad.body.code, "vin_unknown");
  await request(app).get("/api/customer/vin/1FUJGLDR0CLBP8834").expect(401); // signed in only
});

test("decode a saved truck's VIN (fills only empty fields), then check recalls that may apply", async () => {
  const c = await customer();
  const t = await c.post("/api/customer/trucks").set(H).send({ truckType: "Semi / Class 8", nickname: "Unit 7", model: "Cascadia Evolution", vin: "1FUJGLDR0CLBP8834" }).expect(201);
  const d = await c.post(`/api/customer/trucks/${t.body.id}/decode-vin`).set(H).expect(200);
  assert.equal(d.body.year, 2012);
  assert.equal(d.body.make, "Freightliner");
  assert.equal(d.body.model, "Cascadia Evolution", "owner's own model text is kept");
  assert.ok(d.body.vin_decoded.gvwr.startsWith("Class 8"));
  await q("UPDATE customer_trucks SET model='Cascadia' WHERE id=$1", [t.body.id]);
  const r = await c.get(`/api/customer/trucks/${t.body.id}/recalls`).expect(200);
  assert.equal(r.body.recalls.length, 2);
  assert.ok(r.body.recalls.some((x: any) => x.parkIt));
  const other = await customer();
  await other.get(`/api/customer/trucks/${t.body.id}/recalls`).expect(403); // not your truck
});
