/**
 * Security and core-flow tests against a real Postgres database.
 * Run: DATABASE_URL=postgres://.../heybigtruck_test npm test
 */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.AUTH_RATE_LIMIT = "10000";
process.env.API_RATE_LIMIT = "100000";
process.env.REQUEST_RATE_LIMIT = "10000";
process.env.UPLOAD_DIR = "uploads-test";
process.env.DATABASE_URL ??= "postgres://hbt:hbt@localhost:5432/heybigtruck_test";

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import request from "supertest";

const { createApp } = await import("../server/app.ts");
const { migrate } = await import("../server/migrate.ts");
const { seed } = await import("../server/seed.ts");
const { pool, one, q } = await import("../server/db.ts");
const { sweepExpired } = await import("../server/lib/dispatch.ts");

const app = createApp();
const H = { "x-hbt": "1" };
let phoneSeq = 2000;
const newPhone = () => `(972) 555-${String(phoneSeq++).padStart(4, "0")}`;

async function demoAgent(where: string, params: unknown[] = []) {
  const u = await one(`SELECT id FROM users WHERE is_demo AND ${where} ORDER BY id LIMIT 1`, params);
  assert.ok(u, "demo user exists: " + where);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}
async function signupCustomer(name = "Test Driver") {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: newPhone(), name }).expect(200);
  assert.match(r.body.demoCode, /^\d{6}$/);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  return a;
}
/** Two approved providers that both offer towing, placed at the same spot. */
async function twoTowProviders() {
  const ps = await q("SELECT p.id FROM providers p JOIN users u ON u.provider_id=p.id AND u.is_demo AND u.provider_role='owner' WHERE p.status='approved' ORDER BY p.id LIMIT 2");
  for (const p of ps) {
    await q("UPDATE providers SET categories=ARRAY['towing'], lat=33.0, lng=-97.0, radius_miles=50, tier='premium', subscription='active' WHERE id=$1", [p.id]);
    // Towing needs On-hook insurance on file before staff can approve documents (Batch 1 rule on main's policies table).
    await q(`INSERT INTO provider_policies(provider_id,kind,file_id,expires_at) SELECT id,'on_hook',insurance_file,current_date+200 FROM providers WHERE id=$1 AND insurance_file IS NOT NULL
        ON CONFLICT DO NOTHING`, [p.id]);
  }
  return Promise.all(ps.map((p) => demoAgent("provider_id=$1 AND provider_role='owner'", [p.id]).then((agent) => ({ id: p.id as number, agent }))));
}
const towRequest = { mode: "quick", service: "towing", truckType: "Semi / Class 8", description: "Need a heavy tow now", urgency: "urgent", lat: 33.01, lng: -97.01 };

before(async () => { await migrate(false); await seed(); });
after(async () => { await pool.end(); });

test("customer signs up with a verified phone code", async () => {
  const a = await signupCustomer("Phone Person");
  const me = await a.get("/api/me").expect(200);
  assert.equal(me.body.user.kind, "customer");
  assert.equal(me.body.user.name, "Phone Person");
  const row = await one("SELECT phone_verified_at FROM users WHERE id=$1", [me.body.user.id]);
  assert.ok(row.phone_verified_at);
});

test("wrong codes lock the challenge after 5 tries", async () => {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: newPhone(), name: "Guesser" }).expect(200);
  const wrong = r.body.demoCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: wrong }).expect(400);
  const locked = await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode });
  assert.equal(locked.status, 429);
});

test("a code can only be used once", async () => {
  const a = request.agent(app);
  const r = await a.post("/api/auth/customer/start").set(H).send({ phone: newPhone(), name: "Once" }).expect(200);
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  await request(app).post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(400);
});

test("blocked phone numbers cannot sign up", async () => {
  const r = await request(app).post("/api/auth/customer/start").set(H).send({ phone: "(469) 555-9999", name: "Faker" });
  assert.equal(r.status, 403);
});

test("state-changing calls without the CSRF header or from another site are refused", async () => {
  await request(app).post("/api/auth/customer/start").send({ phone: newPhone(), name: "X" }).expect(403);
  await request(app).post("/api/auth/customer/start").set(H).set("Origin", "https://evil.example").send({ phone: newPhone(), name: "X" }).expect(403);
});

test("signed-out users can't reach private APIs", async () => {
  for (const p of ["/api/customer/requests", "/api/provider/offers", "/api/admin/overview", "/api/threads"]) await request(app).get(p).expect(401);
});

test("customers can't open provider or admin APIs", async () => {
  const c = await signupCustomer();
  await c.get("/api/provider/offers").expect(403);
  await c.get("/api/admin/overview").expect(403);
  await c.post("/api/admin/reset-demo").set(H).expect(403);
});

test("providers can't open admin or customer APIs, and lower admin roles can't edit pricing", async () => {
  const p = await demoAgent("kind='provider' AND provider_role='owner'");
  await p.get("/api/admin/providers").expect(403);
  await p.get("/api/customer/requests").expect(403);
  const support = await demoAgent("admin_role='support'");
  await support.put("/api/admin/plans/basic").set(H).send({ name: "Basic", priceCents: 1, radiusMiles: 25, maxCategories: 1, alertDelayUrgentSec: 0, alertDelayPlannedSec: 0, badge: false }).expect(403);
  const finance = await demoAgent("admin_role='finance'");
  await finance.put("/api/admin/plans/basic").set(H).send({ name: "Basic", priceCents: 10000, radiusMiles: 25, maxCategories: 1, alertDelayUrgentSec: 120, alertDelayPlannedSec: 3600, badge: false }).expect(200);
});

test("phone and exact location stay hidden until a provider accepts", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Hidden Location");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  assert.ok(r.body.providersAlerted >= 1);
  const feed = await p1.agent.get("/api/provider/offers").expect(200);
  const offer = feed.body.offers.find((o: any) => o.id === r.body.id);
  assert.ok(offer, "provider sees the offer");
  const raw = JSON.stringify(offer);
  assert.ok(!raw.includes("555-") && !raw.includes("+1"), "no phone in offer");
  assert.equal(offer.lat, undefined);
  assert.equal(offer.approx_lat, 33.0);
  await p1.agent.get(`/api/provider/jobs/${r.body.id}`).expect(404);
  await p1.agent.get(`/api/requests/${r.body.id}/messages`).expect(403);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const job = await p1.agent.get(`/api/provider/jobs/${r.body.id}`).expect(200);
  assert.match(job.body.customer_phone, /^\+1\d{10}$/);
  assert.equal(job.body.lat, 33.01);
});

test("only one provider can win a request, even when both accept at the same moment", async () => {
  const [p1, p2] = await twoTowProviders();
  const c = await signupCustomer("Race");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const results = await Promise.all([p1, p2].map((p) => p.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H)));
  const codes = results.map((x) => x.status).sort();
  assert.deepEqual(codes, [200, 409]);
  const row = await one("SELECT status, accepted_provider_id FROM requests WHERE id=$1", [r.body.id]);
  assert.equal(row.status, "accepted");
  assert.ok([p1.id, p2.id].includes(row.accepted_provider_id));
  const loser = row.accepted_provider_id === p1.id ? p2 : p1;
  await loser.agent.get(`/api/provider/jobs/${r.body.id}`).expect(404);
});

test("requests expire when the accept window passes", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Expire");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const exp = await one("SELECT expires_at, created_at FROM requests WHERE id=$1", [r.body.id]);
  const minutes = (new Date(exp.expires_at).getTime() - new Date(exp.created_at).getTime()) / 60000;
  assert.ok(minutes > 9.9 && minutes < 10.1, "urgent = 10 minute window");
  await q("UPDATE requests SET expires_at = now() - interval '1 second' WHERE id=$1", [r.body.id]);
  await sweepExpired();
  assert.equal((await one("SELECT status FROM requests WHERE id=$1", [r.body.id])).status, "expired");
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(404);
});

test("planned requests get a 24-hour window, and every provider is alerted at the same moment (no paid ranking)", async () => {
  const [p1, p2] = await twoTowProviders();
  await q("UPDATE providers SET tier='basic' WHERE id=$1", [p2.id]);
  const c = await signupCustomer("Planned");
  const r = await c.post("/api/customer/requests").set(H).send({ ...towRequest, urgency: "planned" }).expect(201);
  const offers = await q("SELECT provider_id, notify_at FROM request_offers WHERE request_id=$1 AND provider_id = ANY($2)", [r.body.id, [p1.id, p2.id]]);
  const premium = offers.find((o) => o.provider_id === p1.id)!, basic = offers.find((o) => o.provider_id === p2.id)!;
  assert.equal(new Date(basic.notify_at).getTime(), new Date(premium.notify_at).getTime(), "Basic and Premium are alerted together");
  const feed = await p2.agent.get("/api/provider/offers").expect(200);
  assert.ok(feed.body.offers.some((o: any) => o.id === r.body.id), "Basic sees it right away");
  const exp = await one("SELECT round(extract(epoch FROM expires_at - created_at) / 3600) AS h FROM requests WHERE id=$1", [r.body.id]);
  assert.equal(Number(exp.h), 24);
});

test("customers can't see or change other customers' requests", async () => {
  const [p1] = await twoTowProviders();
  const a = await signupCustomer("Owner A");
  const b = await signupCustomer("Snoop B");
  const r = await a.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await b.get(`/api/customer/requests/${r.body.id}`).expect(404);
  await b.post(`/api/customer/requests/${r.body.id}/cancel`).set(H).expect(409);
  await b.get(`/api/requests/${r.body.id}/messages`).expect(404);
  void p1;
});

test("reviews only after the job is done, and only once", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Reviewer");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const review = { speed: 5, price: 4, quality: 5, communication: 5, truck_condition: 5, honesty: 5, body: "Great" };
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  await c.post(`/api/customer/requests/${r.body.id}/review`).set(H).send(review).expect(400);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "done" }).expect(409); // can't skip steps
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "in_progress" }).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "done" }).expect(409); // not paid in the app yet
  const qt = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 30000 }).expect(201);
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: qt.body.total_cents }).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "done" }).expect(200);
  await c.post(`/api/customer/requests/${r.body.id}/review`).set(H).send(review).expect(201);
  await c.post(`/api/customer/requests/${r.body.id}/review`).set(H).send(review).expect(409);
});

test("technicians can't accept jobs or change the plan", async () => {
  const t = await demoAgent("provider_role='technician'");
  await t.post("/api/provider/offers/1/accept").set(H).expect(403);
  await t.post("/api/provider/plan").set(H).send({ tier: "premium" }).expect(403);
});

test("pending providers get no alerts and don't show in search", async () => {
  const p = await demoAgent("kind='provider' AND provider_id IN (SELECT id FROM providers WHERE status='pending')");
  const feed = await p.get("/api/provider/offers").expect(200);
  assert.equal(feed.body.offers.length, 0);
  const search = await request(app).get("/api/public/providers?lat=32.78&lng=-96.8&maxMiles=200&limit=100").expect(200);
  const pending = await q("SELECT id FROM providers WHERE status<>'approved'");
  assert.ok(!search.body.some((x: any) => pending.some((p) => p.id === x.id)));
  assert.ok(search.body.every((x: any) => !("license_file" in x) && !("subscription" in x)), "no private fields in search");
});

test("uploads accept real images only", async () => {
  const c = await signupCustomer("Uploader");
  await c.post("/api/files").set(H).attach("file", Buffer.from("<script>alert(1)</script>"), "evil.png").expect(400);
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c80000000049454e44ae426082", "hex");
  const ok = await c.post("/api/files").set(H).attach("file", png, "dot.png").expect(201);
  // Another customer can't read a private upload.
  const other = await signupCustomer("Other");
  await other.get(`/api/files/${ok.body.id}`).expect(403);
  await c.get(`/api/files/${ok.body.id}`).expect(200);
});

test("blocking a customer signs them out and blocks the number", async () => {
  const c = await signupCustomer("To Block");
  const me = (await c.get("/api/me")).body.user;
  const ops = await demoAgent("admin_role='operations'");
  await ops.post(`/api/admin/customers/${me.id}/block`).set(H).send({ blocked: true, reason: "test" }).expect(200);
  await c.get("/api/customer/requests").expect(401);
  const again = await request(app).post("/api/auth/customer/start").set(H).send({ phone: me.phone });
  assert.equal(again.status, 403);
});

test("staff sign-in asks for a code on a new device and rejects wrong passwords", async () => {
  const { DEMO_PASSWORD } = await import("../server/seed.ts");
  const a = request.agent(app);
  await a.post("/api/auth/staff/signin").set(H).send({ email: "ops@heybigtruck.example", password: "wrong-password!" }).expect(401);
  const r = await a.post("/api/auth/staff/signin").set(H).send({ email: "ops@heybigtruck.example", password: DEMO_PASSWORD }).expect(200);
  assert.ok(r.body.challenge, "new device needs a code");
  await a.post("/api/auth/verify").set(H).send({ challenge: r.body.challenge, code: r.body.demoCode }).expect(200);
  await a.post("/api/auth/signout").set(H).expect(200);
  const again = await a.post("/api/auth/staff/signin").set(H).send({ email: "ops@heybigtruck.example", password: DEMO_PASSWORD }).expect(200);
  assert.ok(again.body.challenge && !again.body.signedIn, "HeyBigTruck staff always need a code (F9)");
  // Providers skip the code on a device they already confirmed.
  const owner = await one("SELECT email FROM users WHERE is_demo AND kind='provider' AND provider_role='owner' ORDER BY id LIMIT 1");
  const b = request.agent(app);
  const first = await b.post("/api/auth/staff/signin").set(H).send({ email: owner.email, password: DEMO_PASSWORD }).expect(200);
  await b.post("/api/auth/verify").set(H).send({ challenge: first.body.challenge, code: first.body.demoCode }).expect(200);
  await b.post("/api/auth/signout").set(H).expect(200);
  const second = await b.post("/api/auth/staff/signin").set(H).send({ email: owner.email, password: DEMO_PASSWORD }).expect(200);
  assert.equal(second.body.signedIn, true, "trusted device skips the code for providers");
});

test("the live app refuses to start with demo mode on", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "-e", "await import('./server/config.ts')"], { env: { ...process.env, APP_ENV: "live", DEMO_MODE: "true" }, encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not allowed/);
});

/* ---------------- Quotes, in-app payment, discounts, markup (V3, V20, V21) ---------------- */
const { computeBreakdown } = await import("../server/lib/pricing.ts");

test("pricing math (LP15): customer pays no fee, commission comes out of the payout, provider pays the discount", () => {
  // $500 quote, 10% provider discount, 8% commission. A stray flat fee is ignored: customers never pay one.
  const b = computeBreakdown(50000, { percent: 8, feeCents: 1500, ruleId: 1, scope: "global" }, [{ id: 1, scope: "provider", kind: "percent", percent: 10 }]);
  assert.equal(b.discount_cents, 5000);
  assert.equal(b.total_cents, 45000, "customer pays the price after discount, nothing added");
  assert.equal(b.markup_cents, 3600, "commission is 8% of what the customer paid");
  assert.equal(b.fee_cents, 0);
  assert.equal(b.provider_payout_cents, 41400);
  assert.equal(b.platform_cents, 3600);
  assert.equal(b.total_cents, b.provider_payout_cents + b.platform_cents);
  // Best of each side applies once, and discounts never exceed the quote.
  const big = computeBreakdown(10000, { percent: 0, feeCents: 0, ruleId: null, scope: "none" },
    [{ id: 1, scope: "provider", kind: "amount", amount_cents: 8000 }, { id: 2, scope: "provider", kind: "percent", percent: 5 }, { id: 3, scope: "customer", kind: "amount", amount_cents: 5000 }]);
  assert.equal(big.discount_cents, 10000);
  assert.equal(big.provider_payout_cents, 0);
  assert.deepEqual(big.discounts.map((d) => d.id), [1, 3]);
});

async function pricingSetup() {
  const [p1] = await twoTowProviders();
  await q("DELETE FROM discounts WHERE provider_id=$1", [p1.id]);
  await q("UPDATE markup_rules SET active=false WHERE scope='provider' OR (scope='service' AND service='towing')");
  const finance = await demoAgent("admin_role='finance'");
  await finance.post("/api/admin/markup").set(H).send({ scope: "global", percent: 8, feeCents: 1500 }).expect(201);
  return { p1, finance };
}

test("end to end: discount disclosed to provider, customer pays the server's price, job closes only after payment", async () => {
  const { p1, finance } = await pricingSetup();
  await finance.post("/api/admin/discounts").set(H).send({ scope: "provider", providerId: p1.id, kind: "percent", percent: 10, note: "slow month" }).expect(201);
  const c = await signupCustomer("Payer");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const feed = await p1.agent.get("/api/provider/offers").expect(200);
  const offer = feed.body.offers.find((o: any) => o.id === r.body.id);
  assert.deepEqual(offer.discounts.map((d: any) => d.label), ["10% off"], "provider sees the discount before accepting");
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const qt = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 50000, totalCents: 1 }).expect(201);
  assert.equal(qt.body.total_cents, 45000, "client can't set the total");
  assert.equal(qt.body.provider_payout_cents, 41400);
  assert.equal(qt.body.platform_cents, 3600, "provider sees the commission");
  const seen = await c.get(`/api/customer/requests/${r.body.id}`).expect(200);
  assert.equal(seen.body.quote.total_cents, 45000);
  for (const k of ["markup_percent", "markup_cents", "fee_cents", "provider_payout_cents", "platform_cents"]) assert.equal(seen.body.quote[k], undefined, `customer doesn't see ${k}`);
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: 100 }).expect(409);
  const other = await signupCustomer("Not Mine");
  await other.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: 45000 }).expect(404);
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: 45000 }).expect(200);
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: 45000 }).expect(409);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 1000 }).expect(409); // already paid
  await c.post(`/api/customer/requests/${r.body.id}/cancel`).set(H).expect(409); // paid jobs can't be cancelled by the customer
  const pay = await one("SELECT * FROM payments WHERE request_id=$1", [r.body.id]);
  assert.equal(pay.total_cents, 45000);
  assert.equal(pay.platform_cents, 3600);
  assert.equal(pay.provider_payout_cents, 41400);
  const job = await p1.agent.get(`/api/provider/jobs/${r.body.id}`).expect(200);
  assert.equal(job.body.payment.commission_cents, 3600, "LP16: commission shown on the payout");
  assert.equal(pay.simulated, true);
});

test("a replaced quote can't be paid, and technicians can't send quotes", async () => {
  const { p1 } = await pricingSetup();
  const c = await signupCustomer("Requote");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const q1 = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 20000 }).expect(201);
  const q2 = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 25000 }).expect(201);
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${q1.body.quoteId}/pay`).set(H).send({ expectedTotalCents: q1.body.total_cents }).expect(409);
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${q2.body.quoteId}/pay`).set(H).send({ expectedTotalCents: q2.body.total_cents }).expect(200);
  const tech = await one("SELECT id FROM users WHERE provider_role='technician' AND is_demo LIMIT 1");
  const t = request.agent(app);
  await t.post("/api/auth/demo").set(H).send({ userId: tech.id }).expect(200);
  await t.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 100 }).expect(403);
});

test("customer-side discounts only apply with providers who ticked the box", async () => {
  const { p1, finance } = await pricingSetup();
  const c = await signupCustomer("Fleet Buyer");
  const me = await c.get("/api/me").expect(200);
  await finance.post("/api/admin/discounts").set(H).send({ scope: "customer", customerId: me.body.user.id, kind: "amount", amountCents: 2000 }).expect(201);
  await finance.post(`/api/admin/providers/${p1.id}/customer-discounts`).set(H).send({ enabled: false }).expect(200);
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const off = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote-preview`).set(H).send({ amountCents: 30000 }).expect(200);
  assert.equal(off.body.discount_cents, 0);
  await finance.post(`/api/admin/providers/${p1.id}/customer-discounts`).set(H).send({ enabled: true }).expect(200);
  const on = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote-preview`).set(H).send({ amountCents: 30000 }).expect(200);
  assert.equal(on.body.discount_cents, 2000);
  assert.equal(on.body.total_cents, 30000 - 2000);
});

test("only finance (or owner) can set markup; support can't add discounts", async () => {
  const support = await demoAgent("admin_role='support'");
  await support.post("/api/admin/markup").set(H).send({ scope: "global", percent: 40, feeCents: 0 }).expect(403);
  await support.post("/api/admin/discounts").set(H).send({ scope: "provider", providerId: 1, kind: "percent", percent: 50 }).expect(403);
  const ops = await demoAgent("admin_role='operations'");
  await ops.post("/api/admin/markup").set(H).send({ scope: "global", percent: 40, feeCents: 0 }).expect(403);
  const finance = await demoAgent("admin_role='finance'");
  await finance.post("/api/admin/markup").set(H).send({ scope: "global", percent: 99, feeCents: 0 }).expect(400); // capped at 50%
  const p = await demoAgent("kind='provider' AND provider_role='owner'");
  await p.post("/api/admin/discounts").set(H).send({ scope: "provider", providerId: 1, kind: "percent", percent: 50 }).expect(403);
  const audit = await one("SELECT count(*)::int n FROM audit_log WHERE action='markup.set'");
  assert.ok(audit.n >= 1, "markup changes are audited");
});

test("direct requests reach only the chosen provider", async () => {
  const [p1, p2] = await twoTowProviders();
  const c = await signupCustomer("Direct Asker");
  const r = await c.post("/api/customer/requests").set(H).send({ ...towRequest, mode: "direct", providerId: p1.id }).expect(201);
  assert.equal(r.body.providersAlerted, 1);
  const f1 = await p1.agent.get("/api/provider/offers").expect(200);
  const f2 = await p2.agent.get("/api/provider/offers").expect(200);
  assert.ok(f1.body.offers.some((o: any) => o.id === r.body.id));
  assert.ok(!f2.body.offers.some((o: any) => o.id === r.body.id));
});

/* ------------------------------ F1-F9 ------------------------------ */
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(String(Math.random()) + Date.now())]);
async function uploadPng(agent: any, buf: Buffer = png()) {
  const r = await agent.post("/api/files").set(H).attach("file", buf, "p.png").expect(201);
  return r.body.id as number;
}
async function setSetting(key: string, value: unknown) {
  await q("INSERT INTO app_settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2", [key, JSON.stringify(value)]);
}

test("F1: admin switches turn payments, discounts and markup off and on (finance/owner only)", async () => {
  const support = await demoAgent("admin_role='support'");
  await support.put("/api/admin/settings").set(H).send({ payments_enabled: false }).expect(403);
  const finance = await demoAgent("admin_role='finance'");
  await finance.put("/api/admin/settings").set(H).send({ new_account_max_active: 3 }).expect(403); // safety limits: owner or operations
  await finance.put("/api/admin/settings").set(H).send({ markup_enabled: false, payments_enabled: false }).expect(200);
  const cfg = await request(app).get("/api/config").expect(200);
  assert.deepEqual(cfg.body.features, { payments: false, discounts: true, markup: false, tripFee: 0, priceJumpPercent: 25,
    subscriptions: false, extraServices: false, smsAlerts: true, requestHelp: true, pilotFreePlans: true });
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Switch Tester");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const qt = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 40000 }).expect(201);
  assert.equal(qt.body.total_cents, 40000, "no markup when markup is off");
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: 40000 }).expect(409);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "in_progress" }).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "done" }).expect(200); // no in-app payment needed while it's off
  await finance.put("/api/admin/settings").set(H).send({ markup_enabled: true, payments_enabled: true }).expect(200);
  const audit = await one("SELECT count(*)::int n FROM audit_log WHERE action='setting.change'");
  assert.ok(audit.n >= 2);
});

test("F9: the sign-in answer doesn't reveal whether a phone has an account; the name is asked after the code", async () => {
  const known = await signupCustomer("Known Person");
  const me = (await known.get("/api/me")).body.user;
  const k = await request(app).post("/api/auth/customer/start").set(H).send({ phone: me.phone }).expect(200);
  const phone = newPhone();
  const u = await request(app).post("/api/auth/customer/start").set(H).send({ phone }).expect(200);
  assert.deepEqual(Object.keys(k.body).sort(), Object.keys(u.body).sort());
  const staffPhone = (await one("SELECT phone FROM users WHERE kind='admin' LIMIT 1")).phone;
  const s = await request(app).post("/api/auth/customer/start").set(H).send({ phone: staffPhone }).expect(200);
  assert.deepEqual(Object.keys(s.body).sort(), Object.keys(u.body).sort(), "staff numbers look like any other number");
  await request(app).post("/api/auth/verify").set(H).send({ challenge: s.body.challenge, code: s.body.demoCode }).expect(400);
  const a = request.agent(app);
  const ask = await a.post("/api/auth/verify").set(H).send({ challenge: u.body.challenge, code: u.body.demoCode }).expect(200);
  assert.equal(ask.body.needsName, true);
  await a.post("/api/auth/verify").set(H).send({ challenge: u.body.challenge, code: u.body.demoCode, name: "New Person" }).expect(200);
  assert.equal((await a.get("/api/me")).body.user.name, "New Person");
});

test("F9: at most 5 codes per phone per hour, from any IP", async () => {
  const phone = newPhone();
  for (let i = 0; i < 5; i++) await request(app).post("/api/auth/customer/start").set(H).set("X-Forwarded-For", `10.0.0.${i}`).send({ phone }).expect(200);
  const r = await request(app).post("/api/auth/customer/start").set(H).set("X-Forwarded-For", "10.0.0.99").send({ phone });
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "otp_phone_limit");
});

test("F9: new accounts are capped, far-away pins are flagged, and exact location is hidden after the job", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Fresh Account");
  await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const far = await c.post("/api/customer/requests").set(H).send({ ...towRequest, deviceLat: 36.1, deviceLng: -97.0 }).expect(201);
  assert.match(far.body.locationFlag, /^mismatch:\d+/);
  const third = await c.post("/api/customer/requests").set(H).send(towRequest);
  assert.equal(third.status, 429);
  assert.equal(third.body.code, "active_limit");
  const feed = await p1.agent.get("/api/provider/offers").expect(200);
  assert.equal(feed.body.offers.find((o: any) => o.id === far.body.id).location_warning, true);
  await p1.agent.post(`/api/provider/offers/${far.body.id}/accept`).set(H).expect(200);
  await c.post(`/api/customer/requests/${far.body.id}/cancel`).set(H).expect(200);
  const job = await p1.agent.get(`/api/provider/jobs/${far.body.id}`).expect(200);
  assert.equal(job.body.customer_phone, null);
  assert.equal(job.body.lat, 33.0);
  assert.equal(job.body.device_lat, undefined);
});

test("F3 + F2: guided intake reaches the provider; prep list and live tracking reach the customer", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Intake Driver");
  await c.post("/api/customer/requests").set(H).send({ ...towRequest, intake: { symptoms: ["Not a symptom"] } }).expect(400);
  const r = await c.post("/api/customer/requests").set(H).send({ ...towRequest, intake: { symptoms: ["Loaded trailer", "Won't move"], loaded: true, canMove: false } }).expect(201);
  const feed = await p1.agent.get("/api/provider/offers").expect(200);
  assert.deepEqual(feed.body.offers.find((o: any) => o.id === r.body.id).intake.symptoms, ["Loaded trailer", "Won't move"]);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/prep`).set(H).send({ items: ["Heavy wrecker", "Landoll or lowboy"], note: "Bringing the 50-ton" }).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/location`).set(H).send({ lat: 33.1, lng: -97.1 }).expect(409); // not on the way yet
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "on_the_way" }).expect(200);
  const loc = await p1.agent.post(`/api/provider/jobs/${r.body.id}/location`).set(H).send({ lat: 33.2, lng: -97.2 }).expect(200);
  assert.ok(loc.body.eta_minutes > 5);
  const view = await c.get(`/api/customer/requests/${r.body.id}`).expect(200);
  assert.deepEqual(view.body.prep_items, ["Heavy wrecker", "Landoll or lowboy"]);
  assert.equal(view.body.tracking.lat, 33.2);
  assert.equal(view.body.device_lat, undefined);
});

test("F6: arrival needs a fresh photo; the customer's 'doesn't match' answer reaches staff", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Arrival Driver");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "on_the_way" }).expect(200);
  const skip = await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "in_progress" });
  assert.equal(skip.body.code, "arrival_photo");
  const custPhoto = await uploadPng(c);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/arrive`).set(H).send({ fileId: custPhoto }).expect(403); // not their photo
  const photo = await uploadPng(p1.agent);
  await c.post(`/api/customer/requests/${r.body.id}/arrival-check`).set(H).send({ match: true }).expect(409); // nothing arrived yet
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/arrive`).set(H).send({ fileId: photo }).expect(200);
  await c.get(`/api/files/${photo}`).expect(200); // the customer can see the arrival photo
  await c.post(`/api/customer/requests/${r.body.id}/arrival-check`).set(H).send({ match: false }).expect(400); // needs a reason
  await c.post(`/api/customer/requests/${r.body.id}/arrival-check`).set(H).send({ match: false, note: "Different, older truck" }).expect(200);
  const ops = await demoAgent("admin_role='operations'");
  const v = await ops.get("/api/admin/verification").expect(200);
  assert.ok(v.body.mismatches.some((m: any) => m.id === r.body.id));
});

test("F4: chat photos, read receipts and off-app flags", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Chatty Driver");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  const m = await p1.agent.post(`/api/requests/${r.body.id}/messages`).set(H).send({ body: "Pay me cash and I'll knock 20% off, text me at 214-555-0188" }).expect(201);
  assert.equal(m.body.flagged, true);
  const photo = await uploadPng(c);
  await c.post(`/api/requests/${r.body.id}/messages`).set(H).send({ photoId: photo }).expect(201);
  const list = await c.get(`/api/requests/${r.body.id}/messages`).expect(200);
  assert.equal(list.body[0].flagged, true);
  assert.equal(list.body[0].flag_reason, null, "only staff see why it was flagged");
  await p1.agent.get(`/api/files/${photo}`).expect(200);
  const seen = await p1.agent.get(`/api/requests/${r.body.id}/messages`).expect(200);
  assert.ok(seen.body[0].read_at, "the provider's message was read by the customer");
  const ops = await demoAgent("admin_role='operations'");
  const flags = await ops.get("/api/admin/flags").expect(200);
  assert.ok(flags.body.chats.some((x: any) => x.request_id === r.body.id && /cash deal/.test(x.flag)));
});

test("F5: a truck needs live photos, a real VIN and a passing checklist; staff approve it; badge expires on re-check", async () => {
  const [p1] = await twoTowProviders();
  const truck = { kind: "truck", title: "Test wrecker", year: 2020, make: "Kenworth", model: "T880", plate: "TST001", vin: "1NKZX4TX0LJ000001", services: ["towing"],
    checklist: { annual_inspection: true, tires: true, lights: true, brakes: true, no_leaks: true, safety_gear: true, inspection_date: new Date(Date.now() - 864e5).toISOString().slice(0, 10) } };
  const a = (await p1.agent.post("/api/provider/assets").set(H).send(truck).expect(201)).body.id;
  await p1.agent.post(`/api/provider/assets/${a}/submit`).set(H).expect(400);
  const early = await uploadPng(p1.agent);
  await new Promise((r) => setTimeout(r, 1100));
  const code = (await p1.agent.post("/api/provider/assets/capture-code").set(H).expect(201)).body.code;
  await p1.agent.post(`/api/provider/assets/${a}/photos`).set(H).send({ fileId: early, shot: "front", code }).expect(400);
  const shots: Record<string, any> = {};
  for (const shot of ["front", "side", "plate"]) {
    shots[shot] = png();
    const f = await uploadPng(p1.agent, shots[shot]);
    await p1.agent.post(`/api/provider/assets/${a}/photos`).set(H).send({ fileId: f, shot, code, lat: 33, lng: -97 }).expect(201);
  }
  await p1.agent.post(`/api/provider/assets/${a}/submit`).set(H).expect(200);
  await p1.agent.post(`/api/admin/assets/${a}/decision`).set(H).send({ decision: "approve" }).expect(403);
  const support = await demoAgent("admin_role='support'");
  await support.post(`/api/admin/assets/${a}/decision`).set(H).send({ decision: "approve" }).expect(403);
  const ops = await demoAgent("admin_role='operations'");
  await ops.post(`/api/admin/assets/${a}/decision`).set(H).send({ decision: "approve" }).expect(200);
  const pub = await request(app).get(`/api/public/providers/${p1.id}`).expect(200);
  assert.equal(pub.body.assets.length, 1);
  assert.ok(pub.body.trust.parts.verified_assets >= 1);
  await request(app).get(`/api/files/${pub.body.assets[0].photo_ids[0]}`).expect(200); // approved proof photos are public
  // The same picture can't prove a second truck.
  const p2 = (await twoTowProviders())[1];
  const b = (await p2.agent.post("/api/provider/assets").set(H).send({ ...truck, plate: "OTHER1" }).expect(201)).body.id;
  const code2 = (await p2.agent.post("/api/provider/assets/capture-code").set(H).expect(201)).body.code;
  const copy = await uploadPng(p2.agent, shots.front);
  await p2.agent.post(`/api/provider/assets/${b}/photos`).set(H).send({ fileId: copy, shot: "front", code: code2 }).expect(400);
  const { sweepVerification } = await import("../server/lib/verify.ts");
  await q("UPDATE assets SET expires_at = now() - interval '1 minute' WHERE id=$1", [a]);
  await sweepVerification();
  const pub2 = await request(app).get(`/api/public/providers/${p1.id}`).expect(200);
  assert.equal(pub2.body.assets.length, 0);
});

test("F7 + F8: reviews rate truck condition and honesty; favorites, book again list and receipts", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Repeat Customer");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "in_progress" }).expect(200);
  const qt = await p1.agent.post(`/api/provider/jobs/${r.body.id}/quote`).set(H).send({ amountCents: 20000 }).expect(201);
  await c.get(`/api/customer/requests/${r.body.id}/receipt`).expect(404); // no receipt before paying in the app
  await c.post(`/api/customer/requests/${r.body.id}/quotes/${qt.body.quoteId}/pay`).set(H).send({ expectedTotalCents: qt.body.total_cents }).expect(200);
  await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "done" }).expect(200);
  await c.post(`/api/customer/requests/${r.body.id}/review`).set(H).send({ speed: 5, price: 5, quality: 5, communication: 5, body: "" }).expect(400); // must rate truck + honesty
  await c.post(`/api/customer/requests/${r.body.id}/review`).set(H).send({ speed: 5, price: 5, quality: 5, communication: 5, truck_condition: 4, honesty: 5 }).expect(201);
  const receipt = await c.get(`/api/customer/requests/${r.body.id}/receipt`).expect(200);
  assert.equal(receipt.body.payment.total_cents, qt.body.total_cents);
  assert.match(receipt.body.receipt_no, /^HBT-\d{6}$/);
  const mine = await c.get("/api/customer/providers").expect(200);
  assert.ok(mine.body.some((p: any) => p.id === p1.id && p.jobs_with_me === 1));
  await c.post(`/api/customer/favorites/${p1.id}`).set(H).expect(200);
  const fav = await c.get("/api/customer/providers").expect(200);
  assert.equal(fav.body[0].favorite, true);
  const other = await signupCustomer("Receipt Snoop");
  await other.get(`/api/customer/requests/${r.body.id}/receipt`).expect(404);
});

test("attack lab: all ten scenarios pass, clean up after themselves, and are refused for lower roles", async () => {
  const support = await demoAgent("admin_role='support'");
  await support.post("/api/admin/lab/run").set(H).send({ scenario: "data_theft" }).expect(403);
  const ops = await demoAgent("admin_role='operations'");
  const before = await one("SELECT (SELECT count(*) FROM users)::int u, (SELECT count(*) FROM providers)::int p, (SELECT count(*) FROM requests)::int r");
  for (const scenario of ["data_theft", "fake_flood", "traffic_flood", "payment_tamper", "verification_dodge", "offapp_evasion", "phishing_link", "gps_spoof", "price_hostage", "chameleon"]) {
    const r = await ops.post("/api/admin/lab/run").set(H).send({ scenario }).expect(200);
    const failed = r.body.checks.filter((c: any) => !c.pass);
    assert.equal(failed.length, 0, `${scenario}: ${JSON.stringify(failed, null, 1)}`);
    assert.ok(r.body.passed >= 4, `${scenario} ran its checks`);
  }
  const after = await one("SELECT (SELECT count(*) FROM users)::int u, (SELECT count(*) FROM providers)::int p, (SELECT count(*) FROM requests)::int r");
  assert.deepEqual(after, before, "lab data removed");
  const runs = await ops.get("/api/admin/lab").expect(200);
  assert.ok(runs.body.runs.length >= 10);
});

/* ----------------------------- Stress-test fixes S1-S12 ----------------------------- */
test("S1 + S2: disguised contact details and look-alike links are flagged; normal talk is not", async () => {
  const { offAppFlag } = await import("../server/lib/offapp.ts");
  for (const m of ["call two one four five five five zero one eight eight", "2 1 4 - 5 5 5 - 0 1 8 8", "venm0 me", "z3lle", "IG @joetowing", "find me on fb",
    "pay at bit.ly/x", "https://heybigtruck-support.com/verify"]) assert.ok(offAppFlag(m), "should flag: " + m);
  assert.match(offAppFlag("https://heybigtruck-support.com/verify"), /look-alike/);
  for (const m of ["I'm 5 minutes away, exit 45 off I-35", "The quote is $650, axle is 22.5 inch", "Unit 1042, two trucks", "see heybigtruck.com", "big rig with a flat"])
    assert.equal(offAppFlag(m), "", "should not flag: " + m);
});

test("S3-S7 + S10: GPS jumps, far arrival, late cancel, price jump and customer report feed the risk queue; shadow mode blocks nothing", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Risk Driver");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const id = r.body.id;
  await p1.agent.post(`/api/provider/offers/${id}/accept`).set(H).expect(200);
  await p1.agent.post(`/api/provider/jobs/${id}/status`).set(H).send({ status: "on_the_way" }).expect(200);
  await p1.agent.post(`/api/provider/jobs/${id}/location`).set(H).send({ lat: 33.05, lng: -97.05 }).expect(200);
  for (const lat of [37, 29]) {
    await q("UPDATE requests SET track_at = now() - interval '10 seconds' WHERE id=$1", [id]);
    const j = await p1.agent.post(`/api/provider/jobs/${id}/location`).set(H).send({ lat, lng: -97 }).expect(200);
    assert.equal(j.body.ignored, true);
  }
  const photo = await uploadPng(p1.agent);
  const arr = await p1.agent.post(`/api/provider/jobs/${id}/arrive`).set(H).send({ fileId: photo, lat: 33.3, lng: -97.3 }).expect(200);
  assert.equal(arr.body.far, true);
  const q1 = await p1.agent.post(`/api/provider/jobs/${id}/quote`).set(H).send({ amountCents: 20000 }).expect(201);
  const q2 = await p1.agent.post(`/api/provider/jobs/${id}/quote`).set(H).send({ amountCents: 30000 }).expect(201);
  assert.equal(q1.body.jump_percent, 0); assert.equal(q2.body.jump_percent, 50);
  await c.post(`/api/customer/requests/${id}/report`).set(H).send({ topic: "Price raised after arrival" }).expect(201);
  await c.post(`/api/customer/requests/${id}/report`).set(H).send({ topic: "Other" }).expect(409);
  const kinds = (await q("SELECT kind FROM risk_flags WHERE request_id=$1", [id])).map((f) => f.kind).sort();
  for (const k of ["arrival_far", "customer_report", "gps_jump", "price_jump"]) assert.ok(kinds.includes(k), k);
  const owner = await demoAgent("admin_role='owner'");
  const risk = await owner.get("/api/admin/risk").expect(200);
  assert.equal(risk.body.mode, "shadow");
  const subj = risk.body.subjects.find((s: any) => s.kind === "request" && s.id === id);
  assert.ok(subj && subj.score >= 70, "job scores high: " + subj?.score);
  // Shadow mode: payment still releases the payout.
  await c.post(`/api/customer/requests/${id}/quotes/${q2.body.quoteId}/pay`).set(H).send({ expectedTotalCents: q2.body.total_cents }).expect(200);
  assert.equal((await one("SELECT payout_hold FROM payments WHERE request_id=$1", [id])).payout_hold, false);

  // Enforce mode (owner only): the next high-risk payment is held, and the hold can be released.
  const ops = await demoAgent("admin_role='operations'");
  await ops.put("/api/admin/settings").set(H).send({ risk_mode: "enforce" }).expect(403);
  await q("DELETE FROM risk_flags WHERE provider_id=$1 OR user_id IN (SELECT customer_id FROM requests WHERE id=$2)", [p1.id, id]);
  await owner.put("/api/admin/settings").set(H).send({ risk_mode: "enforce" }).expect(200);
  try {
  const r2 = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  await p1.agent.post(`/api/provider/offers/${r2.body.id}/accept`).set(H).expect(200);
  await q("INSERT INTO risk_flags(kind,request_id,provider_id,detail) VALUES ('shared_phone',$1,$2,'test'), ('arrival_far',$1,$2,'test')", [r2.body.id, p1.id]);
  await p1.agent.post(`/api/provider/jobs/${r2.body.id}/status`).set(H).send({ status: "in_progress" }).expect(200);
  const q3 = await p1.agent.post(`/api/provider/jobs/${r2.body.id}/quote`).set(H).send({ amountCents: 15000 }).expect(201);
  await c.post(`/api/customer/requests/${r2.body.id}/quotes/${q3.body.quoteId}/pay`).set(H).send({ expectedTotalCents: q3.body.total_cents }).expect(200);
  const pay = await one("SELECT id, payout_hold FROM payments WHERE request_id=$1", [r2.body.id]);
  assert.equal(pay.payout_hold, true, "payout held in enforce mode");
  await p1.agent.post(`/api/provider/jobs/${r2.body.id}/status`).set(H).send({ status: "done" }).expect(200); // the job itself is never stopped
  await owner.post(`/api/admin/payments/${pay.id}/release`).set(H).expect(200);
  // 85+ blocks NEW accepts only.
  await q("INSERT INTO risk_flags(kind,provider_id,detail) VALUES ('reused_blocked',$1,'test'), ('usdot_clash',$1,'test')", [p1.id]);
  const r3 = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const blocked = await p1.agent.post(`/api/provider/offers/${r3.body.id}/accept`).set(H).expect(403);
  assert.equal(blocked.body.code, "risk_block");
  } finally { await setSetting("risk_mode", "shadow"); }
  await q("DELETE FROM risk_flags WHERE provider_id=$1", [p1.id]);
});

test("S6: cancelling after the provider is on the way needs a reason, and repeat late cancels limit the customer", async () => {
  const [p1] = await twoTowProviders();
  const c = await signupCustomer("Canceller");
  await setSetting("late_cancel_limit", 2);
  for (let i = 0; i < 2; i++) {
    const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
    await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
    await p1.agent.post(`/api/provider/jobs/${r.body.id}/status`).set(H).send({ status: "on_the_way" }).expect(200);
    const no = await c.post(`/api/customer/requests/${r.body.id}/cancel`).set(H).send({}).expect(400);
    assert.equal(no.body.code, "reason_required");
    await c.post(`/api/customer/requests/${r.body.id}/cancel`).set(H).send({ reason: "Found help another way" }).expect(200);
    assert.ok(await one("SELECT 1 FROM risk_flags WHERE kind='late_cancel' AND request_id=$1", [r.body.id]));
  }
  await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const capped = await c.post("/api/customer/requests").set(H).send(towRequest).expect(429);
  assert.match(capped.body.error, /1 active request/);
  await setSetting("late_cancel_limit", 3);
});

test("S5 + S12: duplicate USDOT holds both businesses; providers reply once to reviews; hiding needs a reason", async () => {
  const [p1, p2] = await twoTowProviders();
  const prof = await p1.agent.get("/api/provider/business").expect(200);
  const b = prof.body;
  const body = (usdot: string) => ({ name: b.name, businessType: b.business_type, categories: b.categories, about: b.about ?? "", city: b.city ?? "Dallas", state: b.state ?? "TX",
    lat: b.lat, lng: b.lng, radiusMiles: b.radius_miles, open247: !!b.open_24_7, hours: b.hours ?? "", mobileService: !!b.mobile_service, brands: b.brands ?? [],
    yearsInBusiness: b.years_in_business ?? 1, rateGuide: b.rate_guide ?? "", usdot });
  await p1.agent.put("/api/provider/business").set(H).send(body("31415926")).expect(200);
  const prof2 = (await p2.agent.get("/api/provider/business").expect(200)).body;
  await p2.agent.put("/api/provider/business").set(H).send({ ...body("31415926"), name: prof2.name }).expect(200);
  const c = await signupCustomer("USDOT Tester");
  const r = await c.post("/api/customer/requests").set(H).send(towRequest).expect(201);
  const held = await p2.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(403);
  assert.equal(held.body.code, "usdot_review");
  const ops = await demoAgent("admin_role='operations'");
  await ops.post(`/api/admin/providers/${p1.id}/docs`).set(H).send({ decision: "approve" }).expect(200);
  await p1.agent.post(`/api/provider/offers/${r.body.id}/accept`).set(H).expect(200);
  await q("UPDATE providers SET usdot_clash=false, usdot='' WHERE id = ANY($1)", [[p1.id, p2.id]]);

  const rv = await one("SELECT id, provider_id FROM reviews WHERE provider_id=$1 AND reply IS NULL LIMIT 1", [p1.id]);
  if (rv) {
    await p1.agent.post(`/api/provider/reviews/${rv.id}/reply`).set(H).send({ reply: "Thanks for the honest feedback." }).expect(200);
    await p1.agent.post(`/api/provider/reviews/${rv.id}/reply`).set(H).send({ reply: "Second reply" }).expect(409);
    await p2.agent.post(`/api/provider/reviews/${rv.id}/reply`).set(H).send({ reply: "Not mine" }).expect(409);
    await ops.post(`/api/admin/reviews/${rv.id}/hide`).set(H).send({ hidden: true }).expect(400);
    await ops.post(`/api/admin/reviews/${rv.id}/hide`).set(H).send({ hidden: true, reason: "Customer asked for money to remove it" }).expect(200);
    await ops.post(`/api/admin/reviews/${rv.id}/hide`).set(H).send({ hidden: false }).expect(200);
  }
});

test("D1 demo password screen guards pages and the API", async () => {
  const gated = createApp({ demoPassword: "Tow-Test-42" });
  // Locked: pages show the password screen, the API refuses, health stays open for the host's checks.
  const page = await request(gated).get("/admin").expect(200);
  assert.match(page.text, /Enter the demo password/);
  const api = await request(gated).get("/api/auth/demo-users").expect(401);
  assert.equal(api.body.code, "demo_locked");
  await request(gated).get("/api/health").expect(200);
  // Wrong password: refused, no cookie.
  const bad = await request(gated).post("/gate").type("form").send({ password: "nope", next: "/admin" }).expect(401);
  assert.equal(bad.headers["set-cookie"], undefined);
  // Right password: cookie, redirect back, then everything opens.
  const ok = await request(gated).post("/gate").type("form").send({ password: "Tow-Test-42", next: "/admin" }).expect(303);
  assert.equal(ok.headers.location, "/admin");
  const cookie = ok.headers["set-cookie"];
  assert.match(String(cookie), /hbt_gate=.*HttpOnly/i);
  await request(gated).get("/api/auth/demo-users").set("Cookie", cookie).expect(200);
  // No open redirect to another site.
  const evil = await request(gated).post("/gate").type("form").send({ password: "Tow-Test-42", next: "//evil.example" }).expect(303);
  assert.equal(evil.headers.location, "/");
  // A forged cookie doesn't work.
  await request(gated).get("/api/auth/demo-users").set("Cookie", "hbt_gate=" + "a".repeat(64)).expect(401);
});
