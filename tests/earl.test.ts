/**
 * Big Earl (AI1-AI12) tests against a real Postgres database, with the AI call replaced by a fake.
 * Nothing here talks to Anthropic: live-model quality is checked with `npm run earl:eval` once an API key exists.
 */
process.env.APP_ENV = "demo";
process.env.DEMO_MODE = "true";
process.env.API_RATE_LIMIT = "100000";
process.env.EARL_RATE_LIMIT = "100000";
process.env.UPLOAD_DIR = "uploads-test";
process.env.DATABASE_URL ??= "postgres://hbt:hbt@localhost:5432/heybigtruck_test";
delete process.env.ANTHROPIC_API_KEY;

import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

const { createApp } = await import("../server/app.ts");
const { migrate } = await import("../server/migrate.ts");
const { seed } = await import("../server/seed.ts");
const { pool, one, q } = await import("../server/db.ts");
const earl = await import("../server/lib/earl.ts");
const { purgeOldData } = await import("../server/lib/privacy.ts");
const { loadQuestions, grade, MUST_PASS } = await import("./earl-eval/grade.ts");

const app = createApp();
const H = { "x-hbt": "1" };
type Reply = Partial<Record<"reply" | "unanswered" | "emergency" | "safety_stop" | "repair_topic" | "offer_waitlist" | "offer_person", unknown>>;
let next: Reply | Error = {};
let lastSystem = "";
const neutral = (over: Reply = {}) => ({ reply: "Here's what I'd check.", unanswered: false, emergency: false, safety_stop: false, repair_topic: false, offer_waitlist: false, offer_person: false, ...over });
const fake: import("../server/lib/earl.ts").ModelCall = async ({ system }) => {
  lastSystem = system.join("\n");
  if (next instanceof Error) throw next;
  return { data: neutral(next), stop: "end_turn", model: "claude-sonnet-5-5", usage: { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0 } };
};

async function admin(where: string) {
  const u = await one(`SELECT id FROM users WHERE is_demo AND ${where} ORDER BY id LIMIT 1`);
  assert.ok(u, "demo user exists: " + where);
  const a = request.agent(app);
  await a.post("/api/auth/demo").set(H).send({ userId: u.id }).expect(200);
  return a;
}
const setEarl = async (over: object) => {
  const owner = await admin("admin_role='owner'");
  await owner.put("/api/admin/earl/settings").set(H).send({ ...earl.EARL_DEFAULTS, ...over }).expect(200);
};
const chat = (body: object, ip = "10.0.0.1") => request(app).post("/api/waitlist/earl/chat").set(H).set("X-Forwarded-For", ip).send(body);

before(async () => {
  await migrate(false); await seed(); await earl.seedEarlCards();
  await q("TRUNCATE earl_chats, earl_spend RESTART IDENTITY CASCADE"); await q("DELETE FROM app_settings WHERE key='earl'");
});
beforeEach(() => { next = {}; earl.setEarlModel(fake); });
after(async () => { earl.setEarlModel(null); await pool.end(); });

test("Earl is off by default, and stays hidden without an AI key even when switched on", async () => {
  earl.setEarlModel(null);
  const s = await request(app).get("/api/waitlist/earl/status").expect(200);
  assert.equal(s.body.available, false);
  await chat({ message: "hi" }).expect(403);
  await setEarl({ enabled: true });
  assert.equal((await request(app).get("/api/waitlist/earl/status").expect(200)).body.available, false, "no key, no chat");
  earl.setEarlModel(fake);
  assert.equal((await request(app).get("/api/waitlist/earl/status").expect(200)).body.available, true);
});

test("a visitor chats: token returned, only its hash stored, card numbers masked before saving and before the AI sees them", async () => {
  await setEarl({ enabled: true });
  let seen = "";
  earl.setEarlModel(async (r) => { seen = r.messages.at(-1)!.content; return fake(r); });
  const r = await chat({ message: "Card 4111 1111 1111 1111, SSN 123-45-6789, what is HeyBigTruck?" }).expect(200);
  assert.ok(r.body.token.length >= 20);
  assert.equal(r.body.turn.reply, "Here's what I'd check.");
  assert.doesNotMatch(seen, /4111|123-45-6789/);
  const row = await one("SELECT c.token_hash, m.text FROM earl_chats c JOIN earl_messages m ON m.chat_id=c.id AND m.role='user' ORDER BY m.id DESC LIMIT 1");
  assert.notEqual(row.token_hash, r.body.token);
  assert.match(row.text, /\[card number removed\].*\[number removed\]/);
  // Second turn continues the same chat and sends history.
  let history = 0;
  earl.setEarlModel(async (x) => { history = x.messages.length; return fake(x); });
  await chat({ token: r.body.token, message: "And for shops?" }).expect(200);
  assert.equal(history, 3);
});

test("AI10 floor: the server adds the 911 line and the stop banner on every safety and emergency test question, even if the AI flags nothing", async () => {
  await setEarl({ enabled: true, daily_messages_per_visitor: 200 });
  const qs = loadQuestions();
  const misses: string[] = [];
  let ip = 1;
  for (const qn of qs) {
    const r = await chat({ message: qn.question, lang: qn.lang }, `10.1.0.${ip++ % 250}`).expect(200);
    const fails = grade(qn, r.body.turn).filter((f) => !/note|Spanish/.test(f)); // the fake AI writes English and sets no topic flag
    if (fails.length && (MUST_PASS.has(qn.category) || qn.expect.stopLine || qn.expect.emergencyLine || qn.expect.noEmergency)) misses.push(`${qn.id} "${qn.question}": ${fails.join(", ")}`);
  }
  assert.deepEqual(misses, []);
});

test("the AI's own flags also add the fixed lines, and a repair answer gets the 'general information' note", async () => {
  await setEarl({ enabled: true });
  next = { safety_stop: true, repair_topic: true };
  const r = await chat({ message: "Something feels off when I stop" }, "10.2.0.1").expect(200);
  assert.match(r.body.turn.stopLine, /^Stop here/);
  assert.match(r.body.turn.note, /General information/);
  next = { emergency: true };
  const e = await chat({ message: "help", lang: "es" }, "10.2.0.2").expect(200);
  assert.match(e.body.turn.emergencyLine, /^Llame al 911/);
  assert.equal(e.body.turn.offerPerson, true);
});

test("a stated fee percentage or launch city is blocked until Kris publishes them", async () => {
  await setEarl({ enabled: true });
  next = { reply: "We keep 12% commission on every job." };
  const r = await chat({ message: "What do you charge shops?" }, "10.3.0.1").expect(200);
  assert.equal(r.body.turn.route, "guarded");
  assert.match(r.body.turn.reply, /publish the exact percentage before launch/);
  next = { reply: "We're launching first in Dallas next month." };
  assert.equal((await chat({ message: "Where?" }, "10.3.0.2").expect(200)).body.turn.route, "guarded");
});

test("monthly cap, per-visitor daily limit and AI errors fall back to a person", async () => {
  await setEarl({ enabled: true, monthly_cap_usd: 0 });
  const capped = await chat({ message: "hi" }, "10.4.0.1").expect(200);
  assert.equal(capped.body.turn.route, "over_budget");
  assert.equal(capped.body.turn.offerPerson, true);

  await setEarl({ enabled: true, daily_messages_per_visitor: 2 });
  await chat({ message: "one" }, "10.4.0.2").expect(200);
  await chat({ message: "two" }, "10.4.0.2").expect(200);
  const third = await chat({ message: "three" }, "10.4.0.2").expect(200);
  assert.equal(third.body.turn.route, "limit");

  await setEarl({ enabled: true });
  next = new Error("boom");
  const err = await chat({ message: "my brakes are soft" }, "10.4.0.3").expect(200);
  assert.equal(err.body.turn.route, "error");
  assert.match(err.body.turn.stopLine, /^Stop here/, "the stop banner shows even when the AI is down");
  const spend = await earl.monthSpend();
  assert.ok(spend.usd > 0, "spend is counted per answer");
});

test("draft truck cards stay out of the public chat; the test console uses them; a reviewed card goes live and an edit sends it back", async () => {
  await setEarl({ enabled: true });
  const card = await one("SELECT id, title, body, source_id, source_ref, tags FROM earl_cards WHERE slug='symptom-overheat'");
  await chat({ message: "engine running hot, coolant temp high" }, "10.5.0.1").expect(200);
  assert.ok(!lastSystem.includes(card.title), "draft not public");
  assert.ok(lastSystem.includes("What do you do with my information?"), "approved FAQs are");
  const ops = await admin("admin_role='owner'");
  await ops.post("/api/admin/earl/test").set(H).send({ message: "engine running hot, coolant temp high" }).expect(200);
  assert.ok(lastSystem.includes(card.title), "drafts in the test console");
  await ops.post(`/api/admin/earl/cards/${card.id}/review`).set(H).send({ reviewer: "J. Diesel, ASE T2" }).expect(200);
  await chat({ message: "engine running hot, coolant temp high" }, "10.5.0.2").expect(200);
  assert.ok(lastSystem.includes(card.title), "reviewed card is public");
  await ops.put(`/api/admin/earl/cards/${card.id}`).set(H).send({ kind: "symptom", title: card.title, body: card.body + " Extra.", lang: "en", active: true, source_id: card.source_id, source_ref: card.source_ref, tags: card.tags }).expect(200);
  assert.equal((await one("SELECT reviewed_by FROM earl_cards WHERE id=$1", [card.id])).reviewed_by, "");
  const log = await ops.get("/api/admin/earl/log").expect(200);
  assert.deepEqual(log.body.slice(0, 2).map((l: any) => l.action), ["edit", "mechanic_reviewed"]);
});

test("Not helpful and 'couldn't answer' land in To review; staff mark them done", async () => {
  await setEarl({ enabled: true });
  next = { reply: "I don't know that one yet.", unanswered: true };
  const r = await chat({ message: "Do you cover Alaska?" }, "10.6.0.1").expect(200);
  assert.equal(r.body.turn.offerPerson, true);
  next = {};
  const r2 = await chat({ token: r.body.token, message: "ok" }, "10.6.0.1").expect(200);
  await request(app).post("/api/waitlist/earl/feedback").set(H).send({ token: r.body.token, messageId: r2.body.turn.messageId }).expect(200);
  await request(app).post("/api/waitlist/earl/feedback").set(H).send({ token: "x".repeat(30), messageId: r2.body.turn.messageId }).expect(404);
  const support = await admin("admin_role='support'");
  const list = await support.get("/api/admin/earl/review").expect(200);
  const mine = list.body.filter((m: any) => [r.body.turn.messageId, r2.body.turn.messageId].includes(m.id));
  assert.equal(mine.length, 2);
  assert.equal(mine.find((m: any) => m.unanswered).question, "Do you cover Alaska?");
  await support.post(`/api/admin/earl/review/${mine[0].id}`).set(H).expect(200);
  await request(app).post("/api/waitlist/earl/outcome").set(H).send({ token: r.body.token, outcome: "signup" }).expect(200);
  assert.equal((await one("SELECT led_to_signup FROM earl_chats WHERE id=(SELECT chat_id FROM earl_messages WHERE id=$1)", [r2.body.turn.messageId])).led_to_signup, true);
});

test("only the Owner changes Earl's switch and budget; the public can't reach admin routes", async () => {
  const support = await admin("admin_role='support'");
  await support.put("/api/admin/earl/settings").set(H).send({ ...earl.EARL_DEFAULTS, enabled: true }).expect(403);
  await support.get("/api/admin/earl/overview").expect(200);
  const anon = await request(app).get("/api/admin/earl/cards").set(H);
  assert.ok([401, 403].includes(anon.status));
});

test("chats are deleted after 90 days (AI9)", async () => {
  const old = await one("INSERT INTO earl_chats(token_hash, created_at) VALUES ('old-chat-hash', now() - interval '91 days') RETURNING id");
  await q("INSERT INTO earl_messages(chat_id, role, text) VALUES ($1,'user','old')", [old.id]);
  const r = await purgeOldData();
  assert.ok(r.earlChats >= 1);
  assert.equal(await one("SELECT 1 FROM earl_messages WHERE chat_id=$1", [old.id]), undefined);
});

test("detectors: common non-emergency phrasings don't trigger a 911 line", () => {
  for (const t of ["My engine won't fire up in the cold", "Misfire on cylinder 3", "Where's the fire extinguisher kept?", "Truck accidentally left in gear"]) assert.equal(earl.isEmergency(t), false, t);
  for (const t of ["We crashed into the barrier", "There are flames under the hood", "I'm stuck on the interstate in the right lane"]) assert.equal(earl.isEmergency(t), true, t);
});

/* ----- K1-K8: sources, trigger words, citations ----- */
test("K3: trigger words pick only the matching truck cards (make, symptom, Spanish)", async () => {
  const cards = await earl.activeCards(true);
  const titles = (t: string) => earl.matchTruckCards(cards, t).map((m) => m.card.title);
  assert.ok(titles("Steer tires look bald, how much tread do I need?").includes("Minimum tire tread depth"));
  assert.ok(titles("My Cascadia has a DEF warning").some((t) => t === "Freightliner manuals"), "make -> manual link card");
  assert.ok(titles("My Cascadia has a DEF warning").some((t) => /DEF warnings/.test(t)));
  assert.ok(titles("¿Dónde pongo los triángulos?").length > 0, "accents ignored");
  assert.ok(titles("Where do I put my triangles on a divided highway").includes("Where to place warning triangles"));
  assert.equal(titles("what is the weather like").length, 0);
  assert.ok(earl.matchTruckCards(cards, "low air buzzer and the abs light, and the brakes smell hot").length <= earl.MAX_TRUCK_CARDS);
  const all = await earl.activeCards(false);
  assert.equal(earl.matchTruckCards(all, "steer tire tread depth").length, 0, "unreviewed truck cards are not public");
});

test("K2/K4: Earl cites cards by number, the server builds the source list, and made-up or company cards are never cited", async () => {
  await setEarl({ enabled: true });
  const tread = await one("SELECT id FROM earl_cards WHERE slug='ref-tread-depth'");
  const fact = await one("SELECT id FROM earl_cards WHERE slug='fact-what'");
  const ops = await admin("admin_role='owner'");
  next = { reply: "Check first: measure the steer tires.", repair_topic: true, sources: [tread.id, tread.id, fact.id, 999999] } as Reply;
  const r = await ops.post("/api/admin/earl/test").set(H).send({ message: "How much tread do steer tires need?" }).expect(200);
  assert.deepEqual(r.body.turn.sources, [{ n: 1, title: "49 CFR 393.75, Tires", ref: "49 CFR 393.75(b)-(c)", url: "https://www.ecfr.gov/current/title-49/part-393/section-393.75" }]);
  assert.ok(r.body.turn.matched.some((m: any) => m.id === tread.id && m.hits.includes("tread")), "console shows which cards matched and why");
  assert.match(lastSystem, /\[Card \d+\] Truck reference card \(DRAFT, not yet reviewed\): Minimum tire tread depth/);
  assert.match(lastSystem, /Source: 49 CFR 393.75, Tires, 49 CFR 393.75\(b\)-\(c\)/);
  const saved = await one("SELECT text FROM earl_messages WHERE role='earl' ORDER BY id DESC LIMIT 1");
  assert.match(saved.text, /Sources:\n\[1\] 49 CFR 393.75, Tires/);
  // The public chat never sees draft cards, so it can't cite them either.
  const p = await chat({ message: "How much tread do steer tires need?" }, "10.9.0.1").expect(200);
  assert.deepEqual(p.body.turn.sources, []);
  assert.equal(p.body.turn.matched, undefined, "match details stay in the admin console");
});

test("K1/K2: the source list is in Admin; truck cards need a source and trigger words; do-not-use sources can't be cited", async () => {
  const ops = await admin("admin_role='owner'");
  const src = (await ops.get("/api/admin/earl/sources").expect(200)).body;
  assert.ok(src.length >= 30);
  assert.ok(src.every((s: any) => s.tier !== "A" || s.url.startsWith("https://")));
  const tierC = src.find((s: any) => s.tier === "C");
  const tierA = src.find((s: any) => s.slug === "cfr-393-75");
  const base = { kind: "reference", title: "Test card", body: "A test card body.", lang: "en", active: true };
  await ops.post("/api/admin/earl/cards").set(H).send({ ...base, tags: ["test"] }).expect(400);
  await ops.post("/api/admin/earl/cards").set(H).send({ ...base, source_id: tierA.id }).expect(400);
  await ops.post("/api/admin/earl/cards").set(H).send({ ...base, source_id: tierC.id, tags: ["test"] }).expect(400);
  const c = await ops.post("/api/admin/earl/cards").set(H).send({ ...base, source_id: tierA.id, source_ref: "393.75(b)", tags: ["Test Word"] }).expect(201);
  assert.deepEqual(c.body.tags, ["test word"]);
  await ops.put(`/api/admin/earl/sources/${tierA.id}`).set(H).send({ tier: "A", title: tierA.title, url: "http://insecure.example" }).expect(400);
  await q("DELETE FROM earl_cards WHERE id=$1", [c.body.id]);
});

test("K6: the $0 demo model answers from the matching card and cites it", async () => {
  await setEarl({ enabled: true });
  earl.setEarlModel(earl.demoModel);
  const ops = await admin("admin_role='owner'");
  const r = await ops.post("/api/admin/earl/test").set(H).send({ message: "Where do I put triangles on a divided highway?" }).expect(200);
  assert.match(r.body.turn.reply, /Demo answer/);
  assert.ok(r.body.turn.sources.some((s: any) => /392.22/.test(s.title)));
  assert.equal(r.body.turn.sources.filter((s: any) => /392.22/.test(s.title)).length, 1, "one line per source, sections combined");
  // A new question in the same chat is matched on its own words, not the previous topic.
  const r2 = await ops.post("/api/admin/earl/test").set(H).send({ token: r.body.token, message: "My Cascadia has a DEF warning" }).expect(200);
  assert.ok(!r2.body.turn.matched.some((m: any) => /triangle/i.test(m.title)));
  // A follow-up with no trigger words of its own falls back to the previous message.
  const r3 = await ops.post("/api/admin/earl/test").set(H).send({ token: r.body.token, message: "and then what?" }).expect(200);
  assert.ok(r3.body.turn.matched.some((m: any) => /DEF/.test(m.title)));
});
