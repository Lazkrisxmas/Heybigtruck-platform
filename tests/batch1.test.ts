/** Batch 1 (approved 2026-12-10): pilot scope, free provider plan, insurance types, fleet fields. Combined with main (C1, 2026-12-10):
 *  the dispatcher pay link is main's version and is tested in handoff.test.ts. */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.AUTH_RATE_LIMIT = "10000";
process.env.API_RATE_LIMIT = "100000";
process.env.REQUEST_RATE_LIMIT = "10000";
process.env.PAY_LINK_RATE_LIMIT = "10000";
process.env.UPLOAD_DIR = "uploads-test";
process.env.DATABASE_URL ??= "postgres://hbt:hbt@localhost:5432/heybigtruck_test";

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

const { createApp } = await import("../server/app.ts");
const { migrate } = await import("../server/migrate.ts");
const { seed } = await import("../server/seed.ts");
const { pool, one, q } = await import("../server/db.ts");

const app = createApp();
const H = { "x-hbt": "1" };
let seq = 8000;
async function customer(name = "Batch One Driver") {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: `(214) 555-${String(seq++).padStart(4, "0")}`, name }).expect(200);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  return a;
}
async function demoAgent(where: string, params: unknown[] = []) {
  const u = await one(`SELECT id FROM users WHERE is_demo AND ${where} ORDER BY id LIMIT 1`, params);
  assert.ok(u, "demo user: " + where);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}
/** One approved towing provider at a known spot, on the cheapest plan with no active subscription (the pilot must ignore both). */
async function towProvider() {
  const p = await one("SELECT p.id FROM providers p JOIN users u ON u.provider_id=p.id AND u.is_demo AND u.provider_role='owner' WHERE p.status='approved' ORDER BY p.id LIMIT 1");
  await q("UPDATE providers SET categories=ARRAY['towing'], lat=32.7, lng=-96.8, radius_miles=50, tier='basic', subscription='cancelled' WHERE id=$1", [p.id]);
  return { id: p.id as number, agent: await demoAgent("provider_id=$1 AND provider_role='owner'", [p.id]) };
}
const tow = { mode: "quick", service: "towing", truckType: "Semi / Class 8", description: "Need a heavy tow now", urgency: "urgent", lat: 32.71, lng: -96.81 };

/** Customer posts, provider accepts and quotes. Returns the ids. */
async function quotedJob(c: any, p: { agent: any }, extra: object = {}) {
  const r = await c.post("/api/customer/requests").set(H).send({ ...tow, ...extra }).expect(201);
  await p.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const qt = await p.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 45000 }).expect(201);
  return { id: r.body.id as number, quoteId: qt.body.quoteId as number, total: qt.body.total_cents as number };
}
const setSetting = (key: string, value: unknown) => q("INSERT INTO app_settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2", [key, JSON.stringify(value)]);

before(async () => { await migrate(false); await seed(); });
after(async () => { await pool.end(); });

test("only Repair, Towing and Tires are live: other services are refused and hidden from search", async () => {
  const c = await customer();
  const r = await c.post("/api/customer/requests").set(H).send({ ...tow, service: "parts" }).expect(400);
  assert.equal(r.body.code, "service_unavailable");
  const s = await request(app).get("/api/public/providers").query({ lat: 32.7, lng: -96.8, service: "rental" }).expect(200);
  assert.deepEqual(s.body, []);
});

test("pilot: free plan reaches providers without a paid subscription, no Preferred badge, paid plan changes refused", async () => {
  const p = await towProvider();
  const c = await customer();
  const r = await c.post("/api/customer/requests").set(H).send(tow).expect(201);
  const offer = await one("SELECT 1 FROM request_offers WHERE request_id=$1 AND provider_id=$2", [r.body.id, p.id]);
  assert.ok(offer, "provider with no paid subscription is still alerted during the pilot");
  const s = await request(app).get("/api/public/providers").query({ lat: 32.7, lng: -96.8, service: "towing" }).expect(200);
  assert.ok(s.body.every((x: any) => x.preferred == null), "no paid badge in the pilot");
  const plan = await p.agent.post("/api/provider/plan").set(H).send({ tier: "premium" }).expect(409);
  assert.equal(plan.body.code, "pilot_free");
  const cfg = await request(app).get("/api/config").expect(200);
  assert.equal(cfg.body.features.pilotFreePlans, true);
});

test("insurance by type: towing needs On-hook before documents can be approved", async () => {
  const p = await towProvider();
  await q("DELETE FROM provider_policies WHERE provider_id=$1 AND kind='on_hook'", [p.id]);
  await q("UPDATE providers SET docs_status='pending' WHERE id=$1", [p.id]);
  const ops = await demoAgent("admin_role='operations'");
  const v = await ops.get("/api/admin/verification").expect(200);
  const row = v.body.docs.find((d: any) => d.id === p.id);
  assert.deepEqual(row.required_policies, ["general_liability", "on_hook"]);
  const no = await ops.post(`/api/admin/providers/${p.id}/docs`).set(H).send({ decision: "approve" }).expect(400);
  assert.match(no.body.error, /on hook/);
  await q("INSERT INTO provider_policies(provider_id,kind,file_id,expires_at) SELECT id,'on_hook',insurance_file,current_date+200 FROM providers WHERE id=$1", [p.id]);
  await ops.post(`/api/admin/providers/${p.id}/docs`).set(H).send({ decision: "approve" }).expect(200);
});

test("fleet fields: unit number and own truck only; receipt shows the unit and first quote vs paid", async () => {
  const p = await towProvider();
  const c = await customer("Fleet Office");
  const other = await customer("Someone Else");
  const t = await other.post("/api/customer/trucks").set(H).send({ truckType: "Semi / Class 8", nickname: "Not yours" }).expect(201);
  await c.post("/api/customer/requests").set(H).send({ ...tow, customerTruckId: t.body.id }).expect(403);
  const mine = await c.post("/api/customer/trucks").set(H).send({ truckType: "Semi / Class 8", nickname: "Unit 214" }).expect(201);
  const job = await quotedJob(c, p, { customerTruckId: mine.body.id, unitNumber: "214" });
  // The provider raises the price; the customer pays the new quote.
  const q2 = await p.agent.post(`/api/provider/jobs/${job.id}/quote`).set(H).send({ amountCents: 52000 }).expect(201);
  await c.post(`/api/customer/requests/${job.id}/quotes/${q2.body.quoteId}/pay`).set(H).send({ expectedTotalCents: q2.body.total_cents }).expect(200);
  const rc = await c.get(`/api/customer/requests/${job.id}/receipt`).expect(200);
  assert.equal(rc.body.unit_number, "214");
  assert.equal(rc.body.first_quote_total_cents, job.total);
  assert.equal(rc.body.payment.total_cents, q2.body.total_cents);
  const row = await one("SELECT customer_truck_id FROM requests WHERE id=$1", [job.id]);
  assert.equal(row.customer_truck_id, mine.body.id);
});

test("pilot switch off: paid plan rules come back", async () => {
  await setSetting("subscriptions_enabled", true);
  try {
    const p = await towProvider();
    const c = await customer();
    const r = await c.post("/api/customer/requests").set(H).send(tow).expect(201);
    assert.ok(!(await one("SELECT 1 FROM request_offers WHERE request_id=$1 AND provider_id=$2", [r.body.id, p.id])), "expired subscription is not alerted");
  } finally { await setSetting("subscriptions_enabled", false); }
});
