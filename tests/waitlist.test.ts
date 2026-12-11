/**
 * Waitlist (W1-W8) tests against a real Postgres database.
 * Run: DATABASE_URL=postgres://.../heybigtruck_test npm test
 */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.API_RATE_LIMIT = "100000";
process.env.WAITLIST_RATE_LIMIT = "10000";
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
let seq = 100;
const uniq = () => seq++;
const driver = (over: object = {}) => {
  const n = uniq();
  return { side: "client", role: "owner_operator", name: "Wanda Driver", email: `wanda${n}@example.com`, zip: "75201", consentEmail: true, ...over };
};
const provider = (over: object = {}) => {
  const n = uniq();
  return { side: "provider", role: "tow", name: "Pat Tow", company: "Pat's Towing", phone: `(214) 555-${String(1000 + n).slice(-4)}`, zip: "76101", services: ["towing"], consentSms: true, ...over };
};
const join = (body: object, expect = 201) => request(app).post("/api/waitlist/join").set(H).send(body).expect(expect);

async function admin(where: string) {
  const u = await one(`SELECT id FROM users WHERE is_demo AND ${where} ORDER BY id LIMIT 1`);
  assert.ok(u, "demo user exists: " + where);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}

before(async () => { await migrate(false); await seed(); await q("TRUNCATE waitlist RESTART IDENTITY CASCADE"); await q("DELETE FROM app_settings WHERE key='waitlist'"); });
after(async () => { await pool.end(); });

test("a driver joins, gets a token, a place in line and a referral code", async () => {
  const r = await join(driver());
  assert.ok(r.body.token.length >= 20);
  assert.equal(r.body.side, "client");
  assert.equal(r.body.firstName, "Wanda");
  assert.equal(r.body.inLaunchMetro, true);
  assert.ok(r.body.position >= 1);
  assert.match(r.body.refCode, /^[A-Z0-9]{7}$/);
  const row = await one("SELECT token_hash, consent_email, consent_text, consent_at FROM waitlist WHERE ref_code=$1", [r.body.refCode]);
  assert.notEqual(row.token_hash, r.body.token, "only the hash of the token is stored");
  assert.equal(row.consent_email, true);
  assert.match(row.consent_text, /^v\d{4}-\d{2}-\d{2} Email:/);
  assert.ok(row.consent_at);
  const me = await request(app).get("/api/waitlist/me").set("x-waitlist-token", r.body.token).expect(200);
  assert.equal(me.body.refCode, r.body.refCode);
  await request(app).get("/api/waitlist/me").set("x-waitlist-token", "x".repeat(32)).expect(404);
});

test("join validation: role must match the side, providers need a service, a contact is required, ZIP is checked", async () => {
  await join(driver({ role: "tow" }), 400);
  await join(provider({ services: [] }), 400);
  await join(driver({ email: "", phone: "" }), 400);
  await join(driver({ zip: "7520" }), 400);
  await join(driver({ email: "not-an-email" }), 400);
  await join(driver({ extra: "field" }), 400);
  await request(app).post("/api/waitlist/join").send(driver()).expect(403); // CSRF header required
});

test("duplicate email or phone gets one generic answer", async () => {
  const d = driver();
  await join(d);
  const again = await join({ ...d, email: d.email.toUpperCase(), name: "Someone Else" }, 409);
  assert.equal(again.body.code, "already_joined");
  const p = provider();
  await join(p);
  const samePhone = await join(provider({ phone: p.phone.replace(/\D/g, "") }), 409);
  assert.equal(samePhone.body.error, again.body.error, "same message either way");
});

test("the honeypot answers like a success and stores nothing", async () => {
  const before = await one("SELECT count(*)::int n FROM waitlist");
  const r = await request(app).post("/api/waitlist/join").set(H).send(driver({ website: "http://spam.example" })).expect(200);
  assert.ok(r.body.token);
  const after = await one("SELECT count(*)::int n FROM waitlist");
  assert.equal(after.n, before.n);
});

test("referrals move a driver up the line; providers have no queue", async () => {
  const first = await join(driver());
  for (let i = 0; i < 3; i++) await join(driver());
  const late = await join(driver());
  assert.ok(late.body.position > 1);
  await join(driver({ ref: late.body.refCode.toLowerCase() }));
  const me = await request(app).get("/api/waitlist/me").set("x-waitlist-token", late.body.token).expect(200);
  assert.equal(me.body.referrals, 1);
  assert.equal(me.body.position, Math.max(1, late.body.position - 5));
  assert.ok(first.body.position >= 1);
  const p = await join(provider({ zip: "10001" }));
  assert.equal(p.body.position, null);
  assert.equal(p.body.inLaunchMetro, false);
});

test("poll answers are checked against the allowed options", async () => {
  const d = await join(driver());
  const t = d.body.token;
  await request(app).post("/api/waitlist/poll").set(H).send({ token: t, answers: { pain: "not-an-option" } }).expect(400);
  await request(app).post("/api/waitlist/poll").set(H).send({ token: t, answers: { radius: "25" } }).expect(400); // provider question
  await request(app).post("/api/waitlist/poll").set(H).send({ token: "y".repeat(32), answers: {} }).expect(404);
  const { POLL } = await import("../shared/waitlist.ts");
  const answers: Record<string, unknown> = { wish: "Show parts prices up front" };
  for (const qn of POLL.client) answers[qn.id] = qn.kind === "many" ? [qn.options![0].id, qn.options![1].id] : qn.options![0].id;
  const ok = await request(app).post("/api/waitlist/poll").set(H).send({ token: t, answers, interviewOk: true }).expect(200);
  assert.equal(ok.body.pollDone, true);
  const row = await one("SELECT poll, interview_ok FROM waitlist WHERE ref_code=$1", [d.body.refCode]);
  assert.equal(row.interview_ok, true);
  assert.equal(row.poll.wish, "Show parts prices up front");
});

test("public counters stay hidden until the owner turns them on and real sign-ups pass the threshold", async () => {
  const hidden = await request(app).get("/api/waitlist/stats").expect(200);
  assert.equal(hidden.body.show, false);
  assert.equal(hidden.body.metroProviders, undefined);
  assert.equal(hidden.body.metroName, undefined, "LP17: the public page names no city, so the API does not send one");
  const owner = await admin("admin_role='owner'");
  const settings = { metro_name: "Dallas–Fort Worth", metro_zip3: ["750", "751", "752", "753", "760", "761", "762"], provider_goal: 50, show_counts: true, count_threshold: 100000, beta_text: "" };
  await owner.put("/api/admin/waitlist/settings").set(H).send(settings).expect(200);
  assert.equal((await request(app).get("/api/waitlist/stats").expect(200)).body.show, false, "below the threshold");
  await owner.put("/api/admin/waitlist/settings").set(H).send({ ...settings, count_threshold: 1 }).expect(200);
  const shown = await request(app).get("/api/waitlist/stats").expect(200);
  assert.equal(shown.body.show, true);
  assert.ok(shown.body.metroProviders >= 1);
  await owner.put("/api/admin/waitlist/settings").set(H).send({ ...settings, show_counts: false }).expect(200);
});

test("admin: list, summary and status for ops/support; settings for the owner only; CSV export is audited", async () => {
  const ops = await admin("admin_role='operations'");
  const support = await admin("admin_role='support'");
  const finance = await admin("admin_role='finance'");
  const list = await ops.get("/api/admin/waitlist?side=provider&metro=all&q=").expect(200);
  assert.ok(list.body.length >= 1);
  assert.ok(list.body.every((w: any) => w.side === "provider"));
  assert.equal(list.body[0].token_hash, undefined, "token hash never leaves the server");
  const sum = await support.get("/api/admin/waitlist/summary").expect(200);
  assert.ok(sum.body.totals.total >= 1);
  assert.ok(sum.body.poll["client.pain"]);
  assert.ok(sum.body.wishes.length >= 1);
  assert.ok(sum.body.outside.some((r: any) => r.zip3 === "100"));
  await finance.get("/api/admin/waitlist").expect(403);
  await request(app).get("/api/admin/waitlist").expect(403); // same as the rest of the admin API
  await ops.put("/api/admin/waitlist/settings").set(H).send({}).expect(403);

  await join(driver({ name: "=HYPERLINK(\"http://x\")" }));
  const csv = await ops.get("/api/admin/waitlist/export.csv?side=all&metro=all&q=").expect(200);
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.text, /^id,created_at,side/);
  assert.match(csv.text, /"'=HYPERLINK/, "formula cells are defused");
  const log = await one("SELECT count(*)::int n FROM audit_log WHERE action='waitlist.export'");
  assert.ok(log.n >= 1);

  const id = list.body[0].id;
  await ops.post(`/api/admin/waitlist/${id}`).set(H).send({ status: "contacted", notes: "Called, wants a demo" }).expect(200);
  await ops.post(`/api/admin/waitlist/${id}`).set(H).send({ status: "bogus" }).expect(400);
  await ops.post(`/api/admin/waitlist/${id}`).set(H).send({ status: "removed" }).expect(200);
  const after = await ops.get("/api/admin/waitlist").expect(200);
  assert.ok(!after.body.some((w: any) => w.id === id), "removed sign-ups leave the list");
});

test("W8: the demo lock lets the waitlist through and keeps the app locked", async () => {
  const gated = createApp({ demoPassword: "Tow-Test-42" });
  const page = await request(gated).get("/waitlist");
  assert.doesNotMatch(page.text, /Enter the demo password/);
  await request(gated).get("/api/waitlist/stats").expect(200);
  await request(gated).post("/api/waitlist/join").set(H).send(driver()).expect(201);
  const app2 = await request(gated).get("/admin").expect(200);
  assert.match(app2.text, /Enter the demo password/);
  await request(gated).get("/api/admin/waitlist").expect(401);
  const asset = await request(gated).get("/assets/app-anything.js");
  assert.match(asset.text, /Enter the demo password/, "app bundles stay locked");
});

test("W8: on the public domain only the waitlist is served", async () => {
  const site = createApp({ publicHosts: "heybigtruck.test" });
  const root = await request(site).get("/?ref=ABC").set("Host", "heybigtruck.test");
  assert.notEqual(root.status, 302, "the home page is the waitlist, not a redirect");
  await request(site).get("/api/waitlist/stats").set("Host", "heybigtruck.test").expect(200);
  const adm = await request(site).get("/admin").set("Host", "heybigtruck.test").expect(302);
  assert.equal(adm.headers.location, "/");
  await request(site).get("/api/me").set("Host", "heybigtruck.test").expect(404);
  await request(site).get("/gate").set("Host", "heybigtruck.test").expect(302);
  const robots = await request(site).get("/robots.txt").set("Host", "heybigtruck.test").expect(200);
  assert.match(robots.text, /Allow: \//);
  const appRobots = await request(site).get("/robots.txt").set("Host", "app.heybigtruck.test").expect(200);
  assert.match(appRobots.text, /Disallow: \//);
  // Other hosts still get the app.
  await request(site).get("/api/health").set("Host", "app.heybigtruck.test").expect(200);
});

/* ----- LP1-LP14 landing page (approved 2026-12-11) ----- */
import http from "node:http";

test("LP5: the free recall check returns public NHTSA recalls and stores nothing about the visitor", async () => {
  let hits = 0;
  const stub = http.createServer((req, res) => {
    hits++;
    assert.match(req.url ?? "", /make=Freightliner&model=Cascadia&modelYear=2021/);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ results: [{ NHTSACampaignNumber: "25V001000", ReportReceivedDate: "01/02/2025", Component: "SERVICE BRAKES, AIR", Summary: "s", Consequence: "c", Remedy: "r", parkIt: false }] }));
  }).listen(0);
  const port = (stub.address() as any).port;
  process.env.NHTSA_API_URL = `http://127.0.0.1:${port}`;
  await q("DELETE FROM public_data_cache WHERE key LIKE 'recalls:2021|freightliner|%'");
  const before = await one("SELECT count(*)::int n FROM waitlist");
  const r = await request(app).get("/api/waitlist/recalls?year=2021&make=Freightliner&model=Cascadia").set(H).expect(200);
  assert.equal(r.body.count, 1);
  assert.equal(r.body.recalls[0].component, "SERVICE BRAKES, AIR");
  await request(app).get("/api/waitlist/recalls?year=2021&make=Freightliner&model=Cascadia").set(H).expect(200);
  assert.equal(hits, 1, "answers are cached by vehicle");
  assert.equal((await one("SELECT count(*)::int n FROM waitlist")).n, before.n);
  await request(app).get("/api/waitlist/recalls?year=1800&make=Freightliner&model=Cascadia").set(H).expect(400);
  await request(app).get("/api/waitlist/recalls?year=2021&make=%3Cscript%3E&model=x").set(H).expect(400);
  stub.close();
  delete process.env.NHTSA_API_URL;
});

test("LP11: a visitor asks a question; staff see it and mark it answered; spam guards apply", async () => {
  await request(app).post("/api/waitlist/question").set(H).send({ name: "Lu", contact: "not a contact", question: "Do you cover Houston?" }).expect(400);
  await request(app).post("/api/waitlist/question").set(H).send({ name: "Lu Diaz", contact: "lu@example.com", question: "Do you cover Houston?", lang: "es", side: "provider" }).expect(201);
  await request(app).post("/api/waitlist/question").set(H).send({ name: "Bot", contact: "bot@example.com", question: "buy stuff", website: "x" }).expect(201);
  assert.equal((await one("SELECT count(*)::int n FROM waitlist_questions WHERE name='Bot'")).n, 0, "honeypot stores nothing");
  const anon = await request(app).get("/api/admin/waitlist/questions").set(H);
  assert.ok([401, 403].includes(anon.status), "not public");
  const support = await admin("admin_role='support'");
  const list = await support.get("/api/admin/waitlist/questions").set(H).expect(200);
  const mine = list.body.find((x: any) => x.name === "Lu Diaz");
  assert.ok(mine);
  assert.equal(mine.lang, "es");
  await support.post(`/api/admin/waitlist/questions/${mine.id}`).set(H).send({ status: "answered" }).expect(200);
  assert.equal((await one("SELECT status FROM waitlist_questions WHERE id=$1", [mine.id])).status, "answered");
});

test("LP2/LP3: one privacy notice, public policies, consent saved with the new wording", async () => {
  const r = await request(app).get("/waitlist/privacy").expect(301);
  assert.equal(r.headers.location, "/policy/privacy");
  const gated = createApp({ demoPassword: "Tow-Test-42" });
  for (const p of ["/policy/privacy", "/policy/terms", "/policy/disputes", "/assets/montserrat-latin-800-normal-abc123.woff2"]) {
    const res = await request(gated).get(p);
    assert.doesNotMatch(res.text ?? "", /Enter the demo password/, p + " is public");
  }
  const j = await join(driver({ phone: "(469) 555-0199", consentSms: true }));
  assert.ok(j.body.token);
  const row = await one("SELECT consent_text FROM waitlist WHERE phone='+14695550199'");
  assert.match(row.consent_text, /^v2026-12-11 /);
  assert.match(row.consent_text, /Reply STOP to opt out, HELP for help\. Consent is not a condition of joining\./);
});
