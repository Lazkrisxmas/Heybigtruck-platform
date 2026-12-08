/**
 * Build & Strategy Handoff (approved 2026-12-09): D1-D3 and H10-H19.
 * Run: DATABASE_URL=postgres://.../heybigtruck_test npm test
 */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.AUTH_RATE_LIMIT = "10000";
process.env.API_RATE_LIMIT = "100000";
process.env.REQUEST_RATE_LIMIT = "10000";
process.env.PAYLINK_RATE_LIMIT = "10000";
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
let phoneSeq = 6000;
const newPhone = () => `(469) 555-${String(phoneSeq++).padStart(4, "0")}`;

async function demoAgent(where: string, params: unknown[] = []) {
  const u = await one(`SELECT id FROM users WHERE is_demo AND ${where} ORDER BY id LIMIT 1`, params);
  assert.ok(u, "demo user exists: " + where);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}
async function signupCustomer(name = "Fleet Driver") {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: newPhone(), name }).expect(200);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  return a;
}
async function towProvider() {
  const p = await one("SELECT p.id FROM providers p JOIN users u ON u.provider_id=p.id AND u.is_demo AND u.provider_role='owner' WHERE p.status='approved' ORDER BY p.id LIMIT 1");
  await q("UPDATE providers SET categories=ARRAY['towing'], lat=33.0, lng=-97.0, radius_miles=50, tier='premium', subscription='active' WHERE id=$1", [p.id]);
  return { id: p.id as number, agent: await demoAgent("provider_id=$1 AND provider_role='owner'", [p.id]) };
}
const VIN = "1XKYD49X0LJ123456";
const tow = { mode: "quick", service: "towing", truckType: "Semi / Class 8", description: "Need a heavy tow now", urgency: "urgent", lat: 33.01, lng: -97.01 };

/** Customer posts a request, the provider accepts and quotes $400. */
async function quotedJob(extra: object = {}) {
  const p = await towProvider();
  const c = await signupCustomer();
  const r = await c.post("/api/customer/requests").set(H).send({ ...tow, ...extra }).expect(201);
  await p.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const qt = await p.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 40000 }).expect(201);
  return { p, c, id: r.body.id as number, qid: qt.body.quoteId as number, total: qt.body.total_cents as number };
}
const tokenOf = (url: string) => url.split("/pay/")[1];

before(async () => { await migrate(false); await seed(); });
after(async () => { await pool.end(); });

test("D3 pilot scope: Repair, Tires, Towing only until staff turn Phase 2 services back on", async () => {
  const c = await signupCustomer();
  const r = await c.post("/api/customer/requests").set(H).send({ ...tow, service: "parts" }).expect(400);
  assert.equal(r.body.code, "service_unavailable");
  const s = await c.get("/api/public/providers?lat=32.78&lng=-96.8&service=rental").expect(200);
  assert.deepEqual(s.body, []);
  const all = await c.get("/api/public/providers?lat=32.78&lng=-96.8&maxMiles=500").expect(200);
  assert.ok(all.body.length > 0);
  assert.ok(all.body.every((p: any) => p.categories.some((x: string) => ["repair", "tires", "towing"].includes(x))), "only pilot businesses in search");
  await request(app).post("/api/auth/provider/signup").set(H).send({ businessName: "Lend Co", businessType: "Lender / financing", name: "Len Der", email: "len@example.com", phone: newPhone(), password: "longpassword1" }).expect(400);
  const ops = await demoAgent("admin_role='operations'");
  await ops.put("/api/admin/settings").set(H).send({ extra_services_enabled: true }).expect(200);
  await c.post("/api/customer/requests").set(H).send({ ...tow, service: "parts", urgency: "planned" }).expect(201);
  await ops.put("/api/admin/settings").set(H).send({ extra_services_enabled: false }).expect(200);
});

test("D1 pilot: no provider plan purchases while subscriptions are off; finance can turn them on", async () => {
  const p = await towProvider();
  await p.agent.post("/api/provider/plan").set(H).send({ tier: "basic" }).expect(409);
  const cfg = await request(app).get("/api/config").expect(200);
  assert.equal(cfg.body.features.subscriptions, false);
  const ops = await demoAgent("admin_role='operations'");
  await ops.put("/api/admin/settings").set(H).send({ subscriptions_enabled: true }).expect(403);
  const fin = await demoAgent("admin_role='finance'");
  await fin.put("/api/admin/settings").set(H).send({ subscriptions_enabled: true }).expect(200);
  await p.agent.post("/api/provider/plan").set(H).send({ tier: "pro" }).expect(200);
  await fin.put("/api/admin/settings").set(H).send({ subscriptions_enabled: false }).expect(200);
});

test("H12: VIN and Unit # are checked, saved, and shown to the provider", async () => {
  const c = await signupCustomer();
  await c.post("/api/customer/requests").set(H).send({ ...tow, vin: "1XKYD49X0LJ12345O" }).expect(400); // letter O isn't allowed in a VIN
  const { p, id } = await quotedJob({ vin: VIN.toLowerCase(), unitNumber: "T-114" });
  const j = await p.agent.get(`/api/provider/jobs/${id}`).expect(200);
  assert.equal(j.body.vin, VIN);
  assert.equal(j.body.unit_number, "T-114");
});

test("H10: the dispatcher pays from a one-time link, without an account, and sees no private details", async () => {
  const { c, p, id, qid, total } = await quotedJob({ vin: VIN, unitNumber: "U-7" });
  const link = await c.post(`/api/customer/requests/${id}/quotes/${qid}/pay-link`).set(H).send({ name: "Dana Dispatch", phone: "(214) 555-0101" }).expect(201);
  const token = tokenOf(link.body.url);
  assert.equal(token.length, 43);
  const stored = await one("SELECT token_hash FROM pay_links WHERE request_id=$1", [id]);
  assert.notEqual(stored.token_hash, token, "only a hash is stored");
  assert.ok(await one("SELECT 1 FROM sms_log WHERE kind='pay_link' AND simulated AND body LIKE $1", [`%/pay/${token}%`]), "demo text logged");
  const seen = await c.get(`/api/customer/requests/${id}`).expect(200);
  assert.equal(seen.body.pay_link.sent_to_name, "Dana Dispatch");

  const anon = request.agent(app);
  const view = await anon.get(`/api/pay/${token}`).expect(200);
  assert.equal(view.body.state, "open");
  assert.equal(view.body.quote.total_cents, total);
  assert.equal(view.body.job.unit_number, "U-7");
  assert.equal(view.body.quote.provider_payout_cents, undefined, "dispatcher doesn't see the payout split");
  const body = JSON.stringify(view.body);
  assert.ok(!/phone|"lat"|"lng"|address/.test(body), "no phone or exact location on the pay page");

  await anon.get("/api/pay/not-a-real-token").expect(400);
  await anon.get(`/api/pay/${"A".repeat(43)}`).expect(404);
  await anon.post(`/api/pay/${token}/pay`).set(H).send({ expectedTotalCents: total, method: "card" }).expect(400); // name required
  await anon.post(`/api/pay/${token}/pay`).set(H).send({ expectedTotalCents: 1, method: "card", payerName: "Dana Dispatch" }).expect(409); // price check
  await anon.post(`/api/pay/${token}/pay`).set(H).send({ expectedTotalCents: total, method: "ach", payerName: "Dana Dispatch" }).expect(200);
  await anon.post(`/api/pay/${token}/pay`).set(H).send({ expectedTotalCents: total, method: "card", payerName: "Dana Dispatch" }).expect(409); // once
  assert.equal((await anon.get(`/api/pay/${token}`).expect(200)).body.state, "paid");
  const pay = await one("SELECT * FROM payments WHERE request_id=$1", [id]);
  assert.equal(pay.payer, "dispatcher");
  assert.equal(pay.method, "ach");
  assert.equal(pay.status, "paid");
  const csv = await anon.get(`/api/pay/${token}/receipt.csv`).expect(200);
  assert.match(csv.text, new RegExp(VIN));
  const j = await p.agent.get(`/api/provider/jobs/${id}`).expect(200);
  assert.equal(j.body.payment.payer_name, "Dana Dispatch");
});

test("H10: a link dies when the quote is replaced, when a new link is sent, or when it expires", async () => {
  const { c, p, id, qid } = await quotedJob();
  const l1 = tokenOf((await c.post(`/api/customer/requests/${id}/quotes/${qid}/pay-link`).set(H).send({ name: "First" }).expect(201)).body.url);
  const l2 = tokenOf((await c.post(`/api/customer/requests/${id}/quotes/${qid}/pay-link`).set(H).send({ name: "Second" }).expect(201)).body.url);
  assert.equal((await request(app).get(`/api/pay/${l1}`).expect(200)).body.state, "revoked");
  const q2 = await p.agent.post(`/api/provider/jobs/${id}/quote`).set(H).send({ amountCents: 45000 }).expect(201);
  assert.equal((await request(app).get(`/api/pay/${l2}`).expect(200)).body.state, "replaced");
  await request(app).post(`/api/pay/${l2}/pay`).set(H).send({ expectedTotalCents: q2.body.total_cents, method: "card", payerName: "Second" }).expect(409);
  const l3 = tokenOf((await c.post(`/api/customer/requests/${id}/quotes/${q2.body.quoteId}/pay-link`).set(H).send({ name: "Third" }).expect(201)).body.url);
  await q("UPDATE pay_links SET expires_at=now() - interval '1 minute' WHERE request_id=$1 AND revoked_at IS NULL", [id]);
  await request(app).post(`/api/pay/${l3}/pay`).set(H).send({ expectedTotalCents: q2.body.total_cents, method: "card", payerName: "Third" }).expect(410);
  const other = await signupCustomer("Stranger");
  await other.post(`/api/customer/requests/${id}/quotes/${q2.body.quoteId}/pay-link`).set(H).send({ name: "Me" }).expect(409);
});

test("H16: fleet money codes wait for a Finance check; the full code is wiped after; rejected codes reopen the quote", async () => {
  const a = await quotedJob();
  await a.c.post(`/api/customer/requests/${a.id}/quotes/${a.qid}/pay`).set(H).send({ expectedTotalCents: a.total, method: "money_code" }).expect(400);
  const r = await a.c.post(`/api/customer/requests/${a.id}/quotes/${a.qid}/pay`).set(H).send({ expectedTotalCents: a.total, method: "money_code", moneyCode: { issuer: "Comdata", code: "cd-778899001" } }).expect(200);
  assert.equal(r.body.pending, true);
  let pay = await one("SELECT * FROM payments WHERE request_id=$1", [a.id]);
  assert.equal(pay.status, "pending_verification");
  assert.equal(pay.payout_hold, true);
  assert.equal(pay.money_code_secret, "CD-778899001");
  const support = await demoAgent("admin_role='support'");
  const sv = await support.get("/api/admin/payments").expect(200);
  assert.equal(sv.body.rows.find((x: any) => x.id === pay.id).money_code, null, "support can't see full codes");
  await support.post(`/api/admin/payments/${pay.id}/money-code`).set(H).send({ decision: "verified" }).expect(403);
  const fin = await demoAgent("admin_role='finance'");
  const fv = await fin.get("/api/admin/payments").expect(200);
  assert.equal(fv.body.rows.find((x: any) => x.id === pay.id).money_code, "CD-778899001");
  await fin.post(`/api/admin/payments/${pay.id}/money-code`).set(H).send({ decision: "verified" }).expect(200);
  pay = await one("SELECT * FROM payments WHERE request_id=$1", [a.id]);
  assert.equal(pay.status, "paid");
  assert.equal(pay.money_code_secret, null);
  assert.equal(pay.payout_hold, false);

  const b = await quotedJob();
  await b.c.post(`/api/customer/requests/${b.id}/quotes/${b.qid}/pay`).set(H).send({ expectedTotalCents: b.total, method: "split", moneyCodeCents: b.total, moneyCode: { issuer: "EFS", code: "EFS123456" } }).expect(400);
  await b.c.post(`/api/customer/requests/${b.id}/quotes/${b.qid}/pay`).set(H).send({ expectedTotalCents: b.total, method: "split", moneyCodeCents: 10000, moneyCode: { issuer: "EFS", code: "EFS123456" } }).expect(200);
  const bp = await one("SELECT * FROM payments WHERE request_id=$1", [b.id]);
  assert.deepEqual(bp.parts.map((x: any) => x.cents), [10000, b.total - 10000]);
  await fin.post(`/api/admin/payments/${bp.id}/money-code`).set(H).send({ decision: "rejected" }).expect(400); // reason needed
  await fin.post(`/api/admin/payments/${bp.id}/money-code`).set(H).send({ decision: "rejected", note: "EFS says code already used" }).expect(200);
  assert.equal(await one("SELECT 1 FROM payments WHERE request_id=$1", [b.id]), undefined);
  const seen = await b.c.get(`/api/customer/requests/${b.id}`).expect(200);
  assert.equal(seen.body.quote.status, "sent", "driver can pay another way");
  await b.c.post(`/api/customer/requests/${b.id}/quotes/${b.qid}/pay`).set(H).send({ expectedTotalCents: b.total, method: "card" }).expect(200);
});

test("D2: disputes within 7 days hold the payout; the provider answers once; staff decide a partial refund", async () => {
  const a = await quotedJob();
  await a.c.post(`/api/customer/requests/${a.id}/dispute`).set(H).send({ reason: "Work not done", details: "Never fixed it at all" }).expect(404); // not paid yet
  await a.c.post(`/api/customer/requests/${a.id}/quotes/${a.qid}/pay`).set(H).send({ expectedTotalCents: a.total, method: "card" }).expect(200);
  await a.c.post(`/api/customer/requests/${a.id}/dispute`).set(H).send({ reason: "Work not done", details: "short" }).expect(400);
  await a.c.post(`/api/customer/requests/${a.id}/dispute`).set(H).send({ reason: "Charged more than the approved quote", details: "Asked me for $100 cash on top" }).expect(201);
  await a.c.post(`/api/customer/requests/${a.id}/dispute`).set(H).send({ reason: "Work not done", details: "Trying a second time here" }).expect(409);
  assert.equal((await one("SELECT payout_hold FROM payments WHERE request_id=$1", [a.id])).payout_hold, true);
  await a.p.agent.post(`/api/provider/jobs/${a.id}/dispute-response`).set(H).send({ response: "The extra was for a part the driver approved by phone" }).expect(200);
  await a.p.agent.post(`/api/provider/jobs/${a.id}/dispute-response`).set(H).send({ response: "Changing my answer now please" }).expect(409);
  const support = await demoAgent("admin_role='support'");
  const d = (await support.get("/api/admin/disputes").expect(200)).body.find((x: any) => x.request_id === a.id);
  await support.post(`/api/admin/disputes/${d.id}`).set(H).send({ decision: "refund_full", note: "Not allowed" }).expect(403);
  const ops = await demoAgent("admin_role='operations'");
  await ops.post(`/api/admin/disputes/${d.id}`).set(H).send({ decision: "refund_partial", refundCents: a.total, note: "Too much" }).expect(400);
  await ops.post(`/api/admin/disputes/${d.id}`).set(H).send({ decision: "refund_partial", refundCents: 10000, note: "Extra part wasn't approved in the app" }).expect(200);
  await ops.post(`/api/admin/disputes/${d.id}`).set(H).send({ decision: "denied", note: "Changed mind" }).expect(409);
  const pay = await one("SELECT * FROM payments WHERE request_id=$1", [a.id]);
  assert.equal(pay.status, "partially_refunded");
  assert.equal(pay.refunded_cents, 10000);
  assert.equal(pay.payout_hold, false);
  const seen = await a.c.get(`/api/customer/requests/${a.id}`).expect(200);
  assert.equal(seen.body.dispute.status, "refund_partial");

  const b = await quotedJob();
  await b.c.post(`/api/customer/requests/${b.id}/quotes/${b.qid}/pay`).set(H).send({ expectedTotalCents: b.total, method: "card" }).expect(200);
  await q("UPDATE payments SET created_at = now() - interval '8 days' WHERE request_id=$1", [b.id]);
  await b.c.post(`/api/customer/requests/${b.id}/dispute`).set(H).send({ reason: "Work not done", details: "Never fixed it at all" }).expect(409);
});

test("H13: receipts download as CSV with VIN and Unit #, and spreadsheet formulas are neutralised", async () => {
  const a = await quotedJob({ vin: VIN, unitNumber: "T-9", truckDetails: "=HYPERLINK(\"http://evil.example\")" });
  await a.c.post(`/api/customer/requests/${a.id}/quotes/${a.qid}/pay`).set(H).send({ expectedTotalCents: a.total, method: "google_pay" }).expect(200);
  const one1 = await a.c.get(`/api/customer/requests/${a.id}/receipt.csv`).expect(200);
  assert.match(one1.headers["content-type"], /text\/csv/);
  assert.match(one1.text, /^Receipt,Paid at,Request #,Unit #,VIN/);
  assert.match(one1.text, new RegExp(`T-9,${VIN}`));
  assert.match(one1.text, /"'=HYPERLINK/);
  const all = await a.c.get("/api/customer/receipts.csv").expect(200);
  assert.equal(all.text.trim().split("\r\n").length, 2);
  const other = await signupCustomer("Nosy");
  await other.get(`/api/customer/requests/${a.id}/receipt.csv`).expect(404);
});

test("H17: urgent texts go only to provider staff who agreed to the exact TCPA wording", async () => {
  const p = await towProvider();
  await p.agent.post("/api/provider/sms-consent").set(H).send({ on: true, agreedText: "yes" }).expect(400);
  const { SMS_CONSENT_TEXT } = await import("../server/routes/provider.ts");
  await p.agent.post("/api/provider/sms-consent").set(H).send({ on: true, agreedText: SMS_CONSENT_TEXT }).expect(200);
  const owner = await one("SELECT id FROM users WHERE provider_id=$1 AND provider_role='owner' AND is_demo ORDER BY id LIMIT 1", [p.id]);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE actor_id=$1 AND action='sms.consent_given'", [owner.id]));
  const c = await signupCustomer();
  const r = await c.post("/api/customer/requests").set(H).send(tow).expect(201);
  const sent = await q("SELECT * FROM sms_log WHERE kind='urgent_alert' AND user_id=$1 AND body LIKE '%URGENT Towing%'", [owner.id]);
  assert.ok(sent.length >= 1 && sent.every((x) => x.simulated));
  const others = await q(`SELECT s.* FROM sms_log s JOIN users u ON u.id=s.user_id WHERE s.kind='urgent_alert' AND u.sms_alerts_consent_at IS NULL`);
  assert.equal(others.length, 0, "no texts without consent");
  await c.post("/api/customer/requests").set(H).send({ ...tow, urgency: "planned" }).expect(201);
  assert.equal((await q("SELECT 1 FROM sms_log WHERE kind='urgent_alert' AND user_id=$1", [owner.id])).length, sent.length, "planned requests don't text");
  void r;
  const tech = await demoAgent("provider_role='technician'");
  const log = await tech.get("/api/admin/sms");
  assert.equal(log.status, 403);
});

test("H14 + H19: insurance by type with expiry dates; FMCSA demo lookup is stored and labelled", async () => {
  const p = await towProvider();
  const biz = (await p.agent.get("/api/provider/business").expect(200)).body;
  assert.deepEqual(biz.required_policies, ["general_liability", "on_hook"]);
  const file = biz.insurance_file;
  const profile = { name: biz.name, businessType: biz.business_type, categories: ["towing"], about: biz.about, city: biz.city, state: biz.state || "TX", lat: biz.lat, lng: biz.lng,
    radiusMiles: 25, open247: biz.open_24_7, hours: biz.hours, mobileService: biz.mobile_service, brands: [], yearsInBusiness: 5, rateGuide: "", photos: [], usdot: biz.usdot };
  await p.agent.put("/api/provider/business").set(H).send({ ...profile, policies: [{ kind: "on_hook", fileId: file, expiresAt: "2020-01-01" }] }).expect(400);
  await p.agent.put("/api/provider/business").set(H).send({ ...profile, categories: ["towing", "financing"] }).expect(400); // D3: no new Phase 2 listings
  await p.agent.put("/api/provider/business").set(H).send({ ...profile, policies: [{ kind: "on_hook", fileId: file, expiresAt: "2031-05-01" }, { kind: "general_liability", fileId: file, expiresAt: "2030-02-01" }] }).expect(200);
  const after = (await p.agent.get("/api/provider/business").expect(200)).body;
  assert.equal(after.docs_status, "pending", "changed insurance goes back to review");
  assert.equal(String(after.insurance_expires_at).slice(0, 10), "2030-02-01", "earliest expiry decides");
  const ops = await demoAgent("admin_role='operations'");
  const v = (await ops.get("/api/admin/verification").expect(200)).body.docs.find((d: any) => d.id === p.id);
  assert.equal(v.policies.length >= 2, true);
  const f = await ops.post(`/api/admin/providers/${p.id}/fmcsa`).set(H).expect(200);
  assert.equal(f.body.source, "demo");
  assert.equal(f.body.found, true);
  assert.ok((await one("SELECT fmcsa FROM providers WHERE id=$1", [p.id])).fmcsa);
  const support = await demoAgent("admin_role='support'");
  await support.post(`/api/admin/providers/${p.id}/fmcsa`).set(H).expect(403);
});
