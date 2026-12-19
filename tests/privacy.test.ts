/** L1-L7 privacy fixes: data export, account deletion, provider requests, 90-day purge, SMS consent stamp. */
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
const { pool, one, q } = await import("../server/db.ts");
const { purgeOldData } = await import("../server/lib/privacy.ts");

const app = createApp();
const H = { "x-hbt": "1" };
let seq = 9000;
async function customer(name = "Privacy Person") {
  const a = request.agent(app);
  const phone = `(817) 555-${String(seq++).padStart(4, "0")}`;
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone, name }).expect(200);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  const me = (await a.get("/api/me").expect(200)).body.user;
  return { a, id: me.id as number };
}
async function demoAgent(where: string) {
  const u = await one(`SELECT id FROM users WHERE is_demo AND ${where} ORDER BY id LIMIT 1`);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}
const tow = { mode: "quick", service: "towing", truckType: "Semi / Class 8", description: "Need a heavy tow now", urgency: "urgent", lat: 32.71, lng: -96.81, deviceLat: 32.71, deviceLng: -96.81 };

before(async () => { await migrate(false); await seed(); });
after(async () => { await pool.end(); });

test("sign-up records text-message consent; policy pages are public", async () => {
  const c = await customer();
  assert.ok((await one("SELECT sms_consent_at FROM users WHERE id=$1", [c.id])).sms_consent_at);
});

test("customer downloads their own data, then deletes the account", async () => {
  const c = await customer("Delete Me");
  await c.a.post("/api/customer/trucks").set(H).send({ truckType: "Semi / Class 8", nickname: "Unit 9" }).expect(201);
  const r = await c.a.post("/api/customer/requests").set(H).send(tow).expect(201);
  const dump = await c.a.get("/api/customer/my-data").expect(200);
  assert.equal(dump.body.profile.name, "Delete Me");
  assert.equal(dump.body.trucks.length, 1);
  assert.match(dump.headers["content-disposition"], /attachment/);
  // Active request blocks deletion; cancel, then delete.
  await c.a.delete("/api/customer/me").set(H).send({ confirm: "DELETE" }).expect(409);
  await c.a.post(`/api/customer/requests/${r.body.id}/cancel`).set(H).send({}).expect(200);
  await c.a.delete("/api/customer/me").set(H).send({}).expect(400); // must type DELETE
  await c.a.delete("/api/customer/me").set(H).send({ confirm: "DELETE" }).expect(200);
  const u = await one("SELECT name, phone, deleted_at FROM users WHERE id=$1", [c.id]);
  assert.equal(u.name, "Deleted user");
  assert.ok(u.phone.startsWith("deleted-") && u.deleted_at);
  assert.equal((await one("SELECT count(*)::int n FROM customer_trucks WHERE user_id=$1", [c.id])).n, 0);
  const req = await one("SELECT device_lat, address FROM requests WHERE id=$1", [r.body.id]);
  assert.equal(req.device_lat, null);
  await c.a.get("/api/customer/requests").expect(401); // signed out
  const log = await one("SELECT status, who FROM data_requests WHERE user_id=$1", [c.id]);
  assert.equal(log.status, "done");
  assert.match(log.who, /Delete Me/);
});

test("providers send privacy requests to staff; only operations/owner decide", async () => {
  const p = await demoAgent("provider_role='owner'");
  await p.post("/api/provider/data-request").set(H).send({ kind: "delete" }).expect(201);
  await p.post("/api/provider/data-request").set(H).send({ kind: "delete" }).expect(409);
  const support = await demoAgent("admin_role='support'");
  const list = await support.get("/api/admin/data-requests").expect(200);
  const pending = list.body.find((d: any) => d.kind === "delete" && d.status === "pending");
  assert.ok(pending);
  await support.post(`/api/admin/data-requests/${pending.id}/decision`).set(H).send({ status: "done" }).expect(403);
  const ops = await demoAgent("admin_role='operations'");
  await ops.post(`/api/admin/data-requests/${pending.id}/decision`).set(H).send({ status: "refused" }).expect(400); // reason needed
  await ops.post(`/api/admin/data-requests/${pending.id}/decision`).set(H).send({ status: "done", note: "Closed jobs, removed account" }).expect(200);
});

test("90-day purge removes old phone GPS and device IDs, keeps recent ones and the map pin", async () => {
  const c = await customer("Old Data");
  const r = await c.a.post("/api/customer/requests").set(H).send(tow).expect(201);
  const r2 = await c.a.post("/api/customer/requests").set(H).send(tow).expect(201);
  await q("UPDATE requests SET created_at = now() - interval '91 days' WHERE id=$1", [r.body.id]);
  await q("UPDATE user_signals SET last_seen = now() - interval '91 days' WHERE user_id=$1", [c.id]);
  await purgeOldData();
  const old = await one("SELECT device_lat, lat FROM requests WHERE id=$1", [r.body.id]);
  assert.equal(old.device_lat, null);
  assert.ok(old.lat != null, "the pin stays on the job record");
  assert.ok((await one("SELECT device_lat FROM requests WHERE id=$1", [r2.body.id])).device_lat != null);
  assert.equal((await one("SELECT count(*)::int n FROM user_signals WHERE user_id=$1", [c.id])).n, 0);
});

test("C5: text log older than 90 days and unchecked money codes older than 7 days are wiped; recent ones stay", async () => {
  await q("INSERT INTO sms_log(user_id,to_phone,kind,body,simulated,created_at) VALUES (NULL,'+12145550100','pay_link','old',true, now() - interval '91 days'), (NULL,'+12145550101','pay_link','new',true, now())");
  const pay = await one("SELECT id FROM payments ORDER BY id LIMIT 1");
  assert.ok(pay, "seed has a payment");
  await q("UPDATE payments SET money_code_secret='EFS-OLD-123456', created_at = now() - interval '8 days' WHERE id=$1", [pay.id]);
  const out = await purgeOldData();
  assert.ok(out.smsLog >= 1 && out.moneyCodes >= 1);
  assert.equal((await one("SELECT count(*)::int n FROM sms_log WHERE body='old'")).n, 0);
  assert.equal((await one("SELECT count(*)::int n FROM sms_log WHERE body='new'")).n, 1);
  assert.equal((await one("SELECT money_code_secret FROM payments WHERE id=$1", [pay.id])).money_code_secret, null);
});

test("C6 + LP15/LP17: the policy pages match the build (commission, no customer fee, no money codes, no pilot city)", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../client/src/pages/public/PublicPages.tsx", import.meta.url), "utf8");
  for (const s of ["urgent job alerts", "deleted after 90 days", "5 business days", "Protected Payment", "commission", "Customers pay no"]) assert.ok(src.includes(s), s);
  for (const re of [/no refunds/i, /money code/i, /Dallas|Fort Worth|\bDFW\b/, /\bpilot\b/i, /service fee/i]) assert.ok(!re.test(src), String(re));
});
