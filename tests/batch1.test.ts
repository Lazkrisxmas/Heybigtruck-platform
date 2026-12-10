/** Batch 1 (approved 2026-12-10): pilot scope, free provider plan, insurance types, fleet fields, dispatcher pay-link. */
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
const tokenOf = (url: string) => url.split("/pay/")[1];

before(async () => { await migrate(false); await seed(); });
after(async () => { await pool.end(); });

test("only Repair, Towing and Tires are live: other services are refused and hidden from search", async () => {
  const c = await customer();
  const r = await c.post("/api/customer/requests").set(H).send({ ...tow, service: "parts" }).expect(400);
  assert.equal(r.body.code, "service_not_live");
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
  await q("UPDATE providers SET on_hook_file=NULL, docs_status='pending' WHERE id=$1", [p.id]);
  const ops = await demoAgent("admin_role='operations'");
  const v = await ops.get("/api/admin/verification").expect(200);
  const row = v.body.docs.find((d: any) => d.id === p.id);
  assert.deepEqual(row.required_insurance, ["general_liability", "on_hook"]);
  const no = await ops.post(`/api/admin/providers/${p.id}/docs`).set(H).send({ decision: "approve" }).expect(400);
  assert.match(no.body.error, /on hook/);
  await q("UPDATE providers SET on_hook_file=insurance_file WHERE id=$1", [p.id]);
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

test("pay link: dispatcher sees a masked quote and pays without an account; link is single-use", async () => {
  const p = await towProvider();
  const c = await customer("Driver Dan");
  const job = await quotedJob(c, p, { address: "I-20 WB exit 470, Pilot fuel island", unitNumber: "88" });
  const other = await customer("Not The Driver");
  await other.post(`/api/customer/requests/${job.id}/quotes/${job.quoteId}/pay-link`).set(H).send({ payerName: "Maria" }).expect(404);
  const link = await c.post(`/api/customer/requests/${job.id}/quotes/${job.quoteId}/pay-link`).set(H).send({ payerName: "Maria (dispatch)", payerContact: "dispatch@fleet.example" }).expect(201);
  const token = tokenOf(link.body.url);
  assert.ok(token.length >= 40);
  const stored = await one("SELECT token_hash FROM pay_links WHERE request_id=$1", [job.id]);
  assert.notEqual(stored.token_hash, token, "only a hash is stored");
  const anon = request(app);
  const view = await anon.get(`/api/public/pay/${token}`).expect(200);
  assert.equal(view.body.state, "open");
  assert.equal(view.body.total_cents, job.total);
  assert.equal(view.body.unit_number, "88");
  const raw = JSON.stringify(view.body);
  assert.ok(!raw.includes("Pilot fuel") && !/\+1\d{10}/.test(raw) && !("lat" in view.body), "no address, phone or location");
  await anon.post(`/api/public/pay/${token}/pay`).set(H).send({ expectedTotalCents: job.total + 1, payerName: "Maria" }).expect(409);
  await anon.post(`/api/public/pay/${token}/pay`).set(H).send({ expectedTotalCents: job.total, payerName: "Maria" }).expect(200);
  const pay = await one("SELECT payer_name, pay_link_id FROM payments WHERE request_id=$1", [job.id]);
  assert.equal(pay.payer_name, "Maria");
  assert.ok(pay.pay_link_id);
  await anon.post(`/api/public/pay/${token}/pay`).set(H).send({ expectedTotalCents: job.total, payerName: "Maria" }).expect(409);
  assert.equal((await anon.get(`/api/public/pay/${token}`).expect(200)).body.state, "paid");
  await anon.get("/api/public/pay/not-a-real-token-but-long-enough-to-pass-the-regex-check1").expect(404);
  // The saved dispatcher fills the form next time.
  const saved = await c.get("/api/customer/pay-link-contact").expect(200);
  assert.equal(saved.body.name, "Maria (dispatch)");
});

test("pay link dies when the quote is replaced, when a newer link is sent, and after 48 hours", async () => {
  const p = await towProvider();
  const c = await customer("Driver Eve");
  const job = await quotedJob(c, p);
  const l1 = tokenOf((await c.post(`/api/customer/requests/${job.id}/quotes/${job.quoteId}/pay-link`).set(H).send({ payerName: "Office" }).expect(201)).body.url);
  const l2 = tokenOf((await c.post(`/api/customer/requests/${job.id}/quotes/${job.quoteId}/pay-link`).set(H).send({ payerName: "Office" }).expect(201)).body.url);
  assert.equal((await request(app).get(`/api/public/pay/${l1}`).expect(200)).body.state, "revoked");
  await request(app).post(`/api/public/pay/${l1}/pay`).set(H).send({ expectedTotalCents: job.total, payerName: "Office" }).expect(410);
  // New quote from the provider -> the old link no longer works.
  await p.agent.post(`/api/provider/jobs/${job.id}/quote`).set(H).send({ amountCents: 47000 }).expect(201);
  assert.equal((await request(app).get(`/api/public/pay/${l2}`).expect(200)).body.state, "replaced");
  const nq = await one("SELECT id, total_cents FROM quotes WHERE request_id=$1 AND status='sent'", [job.id]);
  const l3 = tokenOf((await c.post(`/api/customer/requests/${job.id}/quotes/${nq.id}/pay-link`).set(H).send({ payerName: "Office" }).expect(201)).body.url);
  await q("UPDATE pay_links SET expires_at = now() - interval '1 minute' WHERE request_id=$1 AND status='active'", [job.id]);
  const exp = await request(app).post(`/api/public/pay/${l3}/pay`).set(H).send({ expectedTotalCents: nq.total_cents, payerName: "Office" }).expect(410);
  assert.equal(exp.body.code, "link_expired");
  // The driver can still pay in the app; that closes out any link.
  await c.post(`/api/customer/requests/${job.id}/quotes/${nq.id}/pay`).set(H).send({ expectedTotalCents: nq.total_cents }).expect(200);
});

test("pilot switch off: paid plan rules come back", async () => {
  await setSetting("pilot_free_plans", false);
  try {
    const p = await towProvider();
    const c = await customer();
    const r = await c.post("/api/customer/requests").set(H).send(tow).expect(201);
    assert.ok(!(await one("SELECT 1 FROM request_offers WHERE request_id=$1 AND provider_id=$2", [r.body.id, p.id])), "expired subscription is not alerted");
  } finally { await setSetting("pilot_free_plans", true); }
});
