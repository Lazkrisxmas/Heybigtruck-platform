/** D1-D6 free tier: Truck File, Tow Bill Check, profile consent, survey, help switch and launch gates. */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.AUTH_RATE_LIMIT = "10000";
process.env.API_RATE_LIMIT = "100000";
process.env.REQUEST_RATE_LIMIT = "10000";
process.env.UPLOAD_DIR = "uploads-test";
process.env.DATABASE_URL ??= "postgres://hbt:hbt@localhost:5432/heybigtruck_test";

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

const { createApp } = await import("../server/app.ts");
const { migrate } = await import("../server/migrate.ts");
const { seed } = await import("../server/seed.ts");
const { pool, one } = await import("../server/db.ts");

const app = createApp();
const H = { "x-hbt": "1" };
let seq = 7000;
async function customer(name = "Free Tier Driver") {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: `(469) 555-${String(seq++).padStart(4, "0")}`, name }).expect(200);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  return a;
}
async function admin(role: string) {
  const u = await one("SELECT id FROM users WHERE is_demo AND kind='admin' AND admin_role=$1 ORDER BY id LIMIT 1", [role]);
  assert.ok(u, "demo admin " + role);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}

before(async () => { await migrate(false); await seed(); });
after(async () => { await pool.end(); });

test("Truck File: add, validate VIN, private to the owner, reminders", async () => {
  const a = await customer(), b = await customer("Other Driver");
  await a.post("/api/customer/trucks").set(H).send({ truckType: "Dump truck", vin: "BADVIN" }).expect(400);
  const t = (await a.post("/api/customer/trucks").set(H).send({ truckType: "Dump truck", year: 2019, make: "Mack", model: "Granite", vin: "1m2ax07c5km012345", milesPerYear: 40000 }).expect(201)).body;
  assert.equal(t.vin, "1M2AX07C5KM012345");
  await b.get(`/api/customer/trucks/${t.id}`).expect(403);
  await b.delete(`/api/customer/trucks/${t.id}`).set(H).expect(403);
  assert.equal((await b.get("/api/customer/trucks").expect(200)).body.length, 0);
  const r = (await a.post(`/api/customer/trucks/${t.id}/reminders`).set(H).send({ title: "Annual DOT inspection", dueOn: "2027-03-01" }).expect(201)).body;
  await b.post(`/api/customer/trucks/${t.id}/reminders/${r.id}/done`).set(H).expect(403);
  await a.post(`/api/customer/trucks/${t.id}/reminders/${r.id}/done`).set(H).expect(200);
  const list = (await a.get("/api/customer/trucks").expect(200)).body;
  assert.equal(list[0].open_reminders, 0);
});

test("Tow Bill Check: customer sends, support answers, customer sees the verdict", async () => {
  const a = await customer("Bill Sender");
  await a.post("/api/customer/tow-bill-checks").set(H).send({ amount: 0 }).expect(400);
  const c = (await a.post("/api/customer/tow-bill-checks").set(H).send({ amount: 2450, miles: 12, city: "Fort Worth", notes: "Charged for 6 hours" }).expect(201)).body;
  assert.equal(c.amount_cents, 245000);
  const fin = await admin("finance");
  await fin.post(`/api/admin/tow-bill-checks/${c.id}/answer`).set(H).send({ verdict: "looks_high", reply: "Six hours for a 12-mile tow is high. Ask for the time log." }).expect(403);
  const sup = await admin("support");
  await sup.post(`/api/admin/tow-bill-checks/${c.id}/answer`).set(H).send({ verdict: "looks_high", reply: "Six hours for a 12-mile tow is high. Ask for the time log." }).expect(200);
  await sup.post(`/api/admin/tow-bill-checks/${c.id}/answer`).set(H).send({ verdict: "looks_fair", reply: "Second answer should be refused." }).expect(404);
  const mine = (await a.get("/api/customer/tow-bill-checks").expect(200)).body;
  assert.equal(mine[0].verdict, "looks_high");
});

test("Profile needs consent; survey answer is stored once and can change", async () => {
  const a = await customer("Profile Person");
  await a.put("/api/customer/profile").set(H).send({ zip: "75201", language: "es", fleetSize: 3, repairSpend: "1k_5k", consent: false }).expect(400);
  await a.put("/api/customer/profile").set(H).send({ zip: "75201", language: "es", fleetSize: 3, repairSpend: "1k_5k", consent: true }).expect(200);
  await a.put("/api/customer/survey").set(H).send({ answer: "maybe" }).expect(200);
  await a.put("/api/customer/survey").set(H).send({ answer: "yes" }).expect(200);
  const p = (await a.get("/api/customer/profile").expect(200)).body;
  assert.equal(p.language, "es"); assert.equal(p.survey, "yes"); assert.ok(p.data_consent_at);
});

test("Help switch: off blocks new requests, taps are counted, gates report them", async () => {
  const fin = await admin("finance");
  await fin.put("/api/admin/settings").set(H).send({ request_help_enabled: false }).expect(403);
  const ops = await admin("operations");
  await ops.put("/api/admin/settings").set(H).send({ request_help_enabled: false }).expect(200);
  try {
    const a = await customer("Early Tapper");
    assert.equal((await a.get("/api/config").expect(200)).body.features.requestHelp, false);
    const r = await a.post("/api/customer/requests").set(H).send({ mode: "quick", service: "towing", truckType: "Semi / Class 8", description: "Need a tow now", urgency: "urgent", lat: 32.8, lng: -96.8 });
    assert.equal(r.status, 403); assert.equal(r.body.code, "help_off");
    await a.post("/api/customer/signals/help-tap").set(H).send({ service: "towing" }).expect(201);
    await a.post("/api/customer/signals/help-tap").set(H).send({ service: "towing" }).expect(201); // de-duplicated within 10 minutes
    const n = await one("SELECT count(*)::int n FROM demand_signals ds JOIN users u ON u.id=ds.user_id WHERE u.name='Early Tapper'");
    assert.equal(n.n, 1);
    const g = (await ops.get("/api/admin/free-tier").expect(200)).body;
    assert.ok(g.metrics.help_taps >= 1); assert.equal(g.gates.registeredTrucks, 1000);
    const cust = await customer();
    await cust.get("/api/admin/free-tier").expect(403);
  } finally {
    await ops.put("/api/admin/settings").set(H).send({ request_help_enabled: true }).expect(200);
  }
});
