import crypto from "node:crypto";
import { Router, type Request } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { one, q } from "../db.ts";
import { HttpError, h, notFound, parse } from "../lib/http.ts";
import { audit, requireAdminRole, sha256 } from "../lib/auth.ts";
import { EARL_DEFAULTS, FIXED_LINES, MODELS, earlSettings, earlTurn, hasApiKey, monthSpend } from "../lib/earl.ts";

/*
 * Big Earl routes. Public half lives under /api/waitlist/earl (outside the demo lock and on the public domain, like the rest of the page).
 * A visitor's chat is tied to a random token kept in their browser; only its hash is stored. No account, no name, no contact in the chat.
 */

const MAX_CHARS = 800;
const MAX_TURNS_PER_CHAT = 40;
const ipHash = (req: Request) => (req.ip ? sha256("earl:" + req.ip) : "");

async function chatByToken(token: unknown, source: "public" | "admin_test") {
  const t = parse(z.string().min(20).max(80), token);
  const r = await one<{ id: number }>("SELECT id FROM earl_chats WHERE token_hash=$1 AND source=$2", [sha256(t), source]);
  if (!r) throw new HttpError(404, "That chat has ended. Start a new one.", "chat_not_found");
  return r.id;
}
async function newChat(req: Request, lang: string, source: "public" | "admin_test") {
  const token = crypto.randomBytes(24).toString("base64url");
  const r = await one<{ id: number }>("INSERT INTO earl_chats(token_hash, ip_hash, lang, source) VALUES ($1,$2,$3,$4) RETURNING id", [sha256(token), ipHash(req), lang, source]);
  return { token, id: r!.id };
}
const turnBody = z.object({ token: z.string().max(80).optional(), message: z.string().trim().min(1, "Type a question").max(MAX_CHARS, `Keep it under ${MAX_CHARS} characters`), lang: z.enum(["en", "es"]).default("en") }).strict();

export const earlPublic = Router();
const chatLimit = rateLimit({ windowMs: 10 * 60_000, limit: Number(process.env.EARL_RATE_LIMIT ?? 30), standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Slow down a little. Try again in a few minutes.", code: "rate_limited" } });

earlPublic.get("/status", h(async (_req, res) => {
  const s = await earlSettings();
  res.set("Cache-Control", "public, max-age=60");
  res.json({ available: s.enabled && hasApiKey() });
}));

earlPublic.post("/chat", chatLimit, h(async (req, res) => {
  const b = parse(turnBody, req.body);
  const s = await earlSettings();
  if (!s.enabled || !hasApiKey()) throw new HttpError(403, FIXED_LINES[b.lang].offDuty, "earl_off");
  const chat = b.token ? { token: b.token, id: await chatByToken(b.token, "public") } : await newChat(req, b.lang, "public");
  // AI6: per-visitor daily limit (by hashed connection) and a cap per chat.
  const used = await one<{ n: number; c: number }>(`SELECT count(*) FILTER (WHERE c.ip_hash=$1 AND m.created_at > now() - interval '1 day')::int n,
      count(*) FILTER (WHERE m.chat_id=$2)::int c
    FROM earl_messages m JOIN earl_chats c ON c.id=m.chat_id WHERE m.role='user' AND c.source='public' AND (c.ip_hash=$1 OR m.chat_id=$2)`, [ipHash(req), chat.id]);
  if ((used?.n ?? 0) >= s.daily_messages_per_visitor || (used?.c ?? 0) >= MAX_TURNS_PER_CHAT) {
    return res.json({ token: chat.token, turn: { reply: FIXED_LINES[b.lang].tooMany, emergencyLine: "", stopLine: "", note: "", offerWaitlist: false, offerPerson: true, route: "limit", messageId: 0 } });
  }
  const turn = await earlTurn({ chatId: chat.id, text: b.message, lang: b.lang, source: "public" });
  res.set("Cache-Control", "no-store");
  res.json({ token: chat.token, turn });
}));

const tokenOnly = z.object({ token: z.string().max(80), messageId: z.number().int().positive().optional() }).strict();
earlPublic.post("/feedback", h(async (req, res) => {
  const b = parse(tokenOnly, req.body);
  const id = await chatByToken(b.token, "public");
  if (!b.messageId) throw new HttpError(400, "Which answer?", "validation");
  const r = await one("UPDATE earl_messages SET unhelpful=true WHERE id=$1 AND chat_id=$2 AND role='earl' RETURNING id", [b.messageId, id]);
  if (!r) throw notFound();
  res.json({ ok: true });
}));
// The page reports a waitlist sign-up made from inside the chat, and a "Talk to a person" press, so Admin can see what the chat leads to.
earlPublic.post("/outcome", h(async (req, res) => {
  const b = parse(z.object({ token: z.string().max(80), outcome: z.enum(["signup", "person"]) }).strict(), req.body);
  const id = await chatByToken(b.token, "public");
  await q(`UPDATE earl_chats SET ${b.outcome === "signup" ? "led_to_signup" : "handed_to_staff"}=true WHERE id=$1`, [id]);
  res.json({ ok: true });
}));

/* ----- Admin > Big Earl ----- */
export const earlAdmin = Router();
earlAdmin.use(requireAdminRole("operations", "support"));

earlAdmin.get("/overview", h(async (_req, res) => {
  const s = await earlSettings();
  const stats = await one(`SELECT count(*) FILTER (WHERE source='public')::int chats, count(*) FILTER (WHERE source='public' AND led_to_signup)::int signups,
      count(*) FILTER (WHERE source='public' AND handed_to_staff)::int handoffs FROM earl_chats WHERE created_at > now() - interval '30 days'`);
  const review = await one(`SELECT count(*)::int n FROM earl_messages WHERE (unanswered OR unhelpful) AND NOT reviewed`);
  const routes = await q(`SELECT route, count(*)::int n FROM earl_messages m JOIN earl_chats c ON c.id=m.chat_id
      WHERE m.role='earl' AND c.source='public' AND m.created_at > now() - interval '30 days' GROUP BY route ORDER BY n DESC`);
  const cards = await one(`SELECT count(*) FILTER (WHERE active)::int active, count(*) FILTER (WHERE kind='symptom' AND active AND reviewed_by='')::int drafts,
      count(*) FILTER (WHERE kind='symptom' AND active AND reviewed_by<>'')::int reviewed FROM earl_cards`);
  res.json({ settings: s, models: MODELS, apiKey: hasApiKey(), spend: await monthSpend(), stats, toReview: review?.n ?? 0, routes, cards });
}));

earlAdmin.put("/settings", requireAdminRole(), h(async (req, res) => {
  const b = parse(z.object({
    enabled: z.boolean(), model: z.enum(MODELS), effort: z.enum(["low", "medium", "high"]),
    monthly_cap_usd: z.number().min(0).max(5000), daily_messages_per_visitor: z.number().int().min(1).max(200),
  }).strict(), { ...EARL_DEFAULTS, ...req.body });
  await q(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES ('earl',$1,$2,now())
           ON CONFLICT (key) DO UPDATE SET value=$1, updated_by=$2, updated_at=now()`, [JSON.stringify(b), req.user!.id]);
  await audit(req.user!.id, "earl.settings", "earl", b);
  res.json(b);
}));

earlAdmin.get("/cards", h(async (_req, res) => {
  res.json(await q(`SELECT c.id, c.kind, c.title, c.body, c.lang, c.active, c.reviewed_by, c.reviewed_at, c.updated_at, u.name AS updated_by_name
    FROM earl_cards c LEFT JOIN users u ON u.id=c.updated_by ORDER BY CASE c.kind WHEN 'rule' THEN 0 WHEN 'fact' THEN 1 WHEN 'faq' THEN 2 ELSE 3 END, c.lang, c.id`));
}));

const cardBody = z.object({ kind: z.enum(["rule", "fact", "faq", "symptom"]), title: z.string().trim().min(3).max(160), body: z.string().trim().min(10).max(3000),
  lang: z.enum(["en", "es"]).default("en"), active: z.boolean().default(true) }).strict();
const snap = (r: any) => r && { kind: r.kind, title: r.title, body: r.body, lang: r.lang, active: r.active, reviewed_by: r.reviewed_by };
const logCard = (cardId: number, userId: number, action: string, before: unknown, after: unknown) =>
  q("INSERT INTO earl_card_log(card_id,user_id,action,before,after) VALUES ($1,$2,$3,$4,$5)", [cardId, userId, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]);

earlAdmin.post("/cards", h(async (req, res) => {
  const b = parse(cardBody, req.body);
  const r = await one(`INSERT INTO earl_cards(kind,title,body,lang,active,updated_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [b.kind, b.title, b.body, b.lang, b.active, req.user!.id]);
  await logCard(r.id, req.user!.id, "create", null, snap(r));
  res.status(201).json(r);
}));

earlAdmin.put("/cards/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(cardBody, req.body);
  const before = await one("SELECT * FROM earl_cards WHERE id=$1", [id]);
  if (!before) throw notFound();
  // A mechanic's review covers the text they read: changing a truck card's wording sends it back for review.
  const textChanged = before.title !== b.title || before.body !== b.body || before.kind !== b.kind;
  const r = await one(`UPDATE earl_cards SET kind=$1, title=$2, body=$3, lang=$4, active=$5, updated_by=$6, updated_at=now(),
      reviewed_by=CASE WHEN $7 AND $1='symptom' THEN '' ELSE reviewed_by END, reviewed_at=CASE WHEN $7 AND $1='symptom' THEN NULL ELSE reviewed_at END
    WHERE id=$8 RETURNING *`, [b.kind, b.title, b.body, b.lang, b.active, req.user!.id, textChanged, id]);
  await logCard(id, req.user!.id, "edit", snap(before), snap(r));
  res.json(r);
}));

earlAdmin.post("/cards/:id/review", requireAdminRole("operations"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ reviewer: z.string().trim().max(120) }).strict(), req.body);
  const before = await one("SELECT * FROM earl_cards WHERE id=$1 AND kind='symptom'", [id]);
  if (!before) throw notFound();
  const r = await one(`UPDATE earl_cards SET reviewed_by=$1, reviewed_at=CASE WHEN $1='' THEN NULL ELSE now() END, updated_by=$2, updated_at=now() WHERE id=$3 RETURNING *`,
    [b.reviewer, req.user!.id, id]);
  await logCard(id, req.user!.id, b.reviewer ? "mechanic_reviewed" : "review_removed", snap(before), snap(r));
  res.json(r);
}));

earlAdmin.get("/log", h(async (_req, res) => {
  res.json(await q(`SELECT l.id, l.card_id, l.action, l.before, l.after, l.created_at, u.name AS user_name, c.title
    FROM earl_card_log l LEFT JOIN users u ON u.id=l.user_id LEFT JOIN earl_cards c ON c.id=l.card_id ORDER BY l.id DESC LIMIT 100`));
}));

/* AI3 weekly loop: answers Earl couldn't give, and answers visitors marked "Not helpful", with the question that led to each. */
earlAdmin.get("/review", h(async (_req, res) => {
  res.json(await q(`SELECT m.id, m.text AS answer, m.unanswered, m.unhelpful, m.route, m.created_at, c.lang, c.source,
      (SELECT u.text FROM earl_messages u WHERE u.chat_id=m.chat_id AND u.id<m.id AND u.role='user' ORDER BY u.id DESC LIMIT 1) AS question
    FROM earl_messages m JOIN earl_chats c ON c.id=m.chat_id WHERE (m.unanswered OR m.unhelpful) AND NOT m.reviewed ORDER BY m.id DESC LIMIT 200`));
}));
earlAdmin.post("/review/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const r = await one("UPDATE earl_messages SET reviewed=true WHERE id=$1 RETURNING id", [id]);
  if (!r) throw notFound();
  res.json({ ok: true });
}));

/* Test console: staff try Earl before switching him on. Works while the public chat is off and uses draft truck cards too. */
earlAdmin.post("/test", h(async (req, res) => {
  const b = parse(turnBody, req.body);
  if (!hasApiKey()) throw new HttpError(409, "No AI key is set up yet. Add ANTHROPIC_API_KEY to the server's secrets.", "earl_no_key");
  const chat = b.token ? { token: b.token, id: await chatByToken(b.token, "admin_test") } : await newChat(req, b.lang, "admin_test");
  res.json({ token: chat.token, turn: await earlTurn({ chatId: chat.id, text: b.message, lang: b.lang, source: "admin_test" }) });
}));
