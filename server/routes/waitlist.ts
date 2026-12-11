import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { one, q } from "../db.ts";
import { HttpError, h, notFound, parse } from "../lib/http.ts";
import { audit, normalizePhone, requireAdminRole, sha256 } from "../lib/auth.ts";
import { recallsFor } from "../lib/nhtsa.ts";
import {
  CLIENT_ROLES, CONSENT_EMAIL, CONSENT_SMS, CONSENT_VERSION, POLL, POLL_OPTIONAL, PROVIDER_ROLES, REFERRAL_JUMP, WAITLIST_SERVICES, type Side,
} from "../../shared/waitlist.ts";

/*
 * W1-W8 waitlist. The public half is reachable without the demo password (see gate.ts) and on the public
 * domain (PUBLIC_SITE_HOSTS); it can only add a sign-up, answer that sign-up's poll and read public counts.
 * Nothing here reads anyone else's details. Admin > Waitlist is the only place sign-ups are listed.
 */

export interface WaitlistSettings { metro_name: string; metro_zip3: string[]; provider_goal: number; show_counts: boolean; count_threshold: number; beta_text: string }
const WL_DEFAULTS: WaitlistSettings = { metro_name: "Dallas–Fort Worth", metro_zip3: ["750", "751", "752", "753", "760", "761", "762"], provider_goal: 50, show_counts: false, count_threshold: 25, beta_text: "" };

export async function waitlistSettings(): Promise<WaitlistSettings> {
  const r = await one<{ value: Partial<WaitlistSettings> }>("SELECT value FROM app_settings WHERE key='waitlist'");
  return { ...WL_DEFAULTS, ...(r?.value ?? {}) };
}

const ids = <T extends readonly { id: string }[]>(a: T) => a.map((x) => x.id) as [string, ...string[]];
const newCode = () => crypto.randomBytes(5).toString("base64url").replace(/[-_]/g, "x").slice(0, 7).toUpperCase();

async function status(id: number) {
  const me = await one(`SELECT w.id, w.side, w.name, w.ref_code, w.poll_at, w.in_launch_metro,
      (SELECT count(*) FROM waitlist r WHERE r.referred_by=w.id AND r.status<>'removed')::int AS referrals,
      (SELECT count(*) FROM waitlist x WHERE x.side=w.side AND x.status<>'removed' AND x.id<=w.id)::int AS rank
    FROM waitlist w WHERE w.id=$1`, [id]);
  if (!me) throw notFound();
  // Drivers see a place in line that improves with referrals. Providers get Founding Provider status instead (no queue).
  const position = me.side === "client" ? Math.max(1, me.rank - REFERRAL_JUMP * me.referrals) : null;
  return { side: me.side as Side, firstName: String(me.name).split(" ")[0], refCode: me.ref_code, referrals: me.referrals, position,
    pollDone: !!me.poll_at, inLaunchMetro: me.in_launch_metro };
}

async function byToken(token: unknown) {
  const t = parse(z.string().min(20).max(80), token);
  const r = await one<{ id: number }>("SELECT id FROM waitlist WHERE token_hash=$1 AND status<>'removed'", [sha256(t)]);
  if (!r) throw new HttpError(404, "We couldn't find that sign-up.", "not_found");
  return r.id;
}

export const waitlistPublic = Router();
const joinLimit = rateLimit({ windowMs: 60 * 60_000, limit: Number(process.env.WAITLIST_RATE_LIMIT ?? 10), standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many sign-ups from this connection. Try again in an hour.", code: "rate_limited" } });

waitlistPublic.get("/stats", h(async (_req, res) => {
  const s = await waitlistSettings();
  const c = await one(`SELECT count(*) FILTER (WHERE side='provider' AND in_launch_metro)::int AS metro_providers,
      count(*) FILTER (WHERE side='client' AND in_launch_metro)::int AS metro_clients,
      count(*)::int AS total FROM waitlist WHERE status<>'removed'`);
  // No numbers leave the server until the owner switches counters on AND real sign-ups pass the threshold.
  const show = s.show_counts && c.total >= s.count_threshold;
  res.set("Cache-Control", "public, max-age=60");
  // LP17: the public page names no city, so the metro name is not sent. LP12: cookieless analytics token, if set.
  res.json({ providerGoal: s.provider_goal, betaText: s.beta_text, show, analyticsToken: process.env.CF_WEB_ANALYTICS_TOKEN || null,
    ...(show ? { metroProviders: c.metro_providers, metroClients: c.metro_clients } : {}) });
}));

waitlistPublic.post("/join", joinLimit, h(async (req, res) => {
  const b = parse(z.object({
    side: z.enum(["client", "provider"]),
    role: z.string().max(40),
    name: z.string().trim().min(2, "Enter your name").max(80),
    company: z.string().trim().max(120).default(""),
    email: z.string().trim().max(160).default(""),
    phone: z.string().trim().max(30).default(""),
    zip: z.string().trim().regex(/^\d{5}$/, "Enter a 5-digit US ZIP code"),
    services: z.array(z.enum(ids(WAITLIST_SERVICES))).max(10).default([]),
    consentSms: z.boolean().default(false),
    consentEmail: z.boolean().default(false),
    ref: z.string().trim().max(20).default(""),
    website: z.string().max(200).default(""), // honeypot: people never see this field
  }).strict(), req.body);
  const roles = b.side === "client" ? ids(CLIENT_ROLES) : ids(PROVIDER_ROLES);
  if (!roles.includes(b.role)) throw new HttpError(400, "Pick what describes you best.", "validation");
  if (b.side === "provider" && !b.services.length) throw new HttpError(400, "Pick at least one service you offer.", "validation");
  const email = b.email.toLowerCase();
  if (email && !z.email().safeParse(email).success) throw new HttpError(400, "Enter a valid email address.", "validation");
  const phone = b.phone ? normalizePhone(b.phone) : "";
  if (!email && !phone) throw new HttpError(400, "Enter an email or a US mobile number so we can reach you.", "validation");

  // Bots fill the hidden field: answer like a success, store nothing.
  if (b.website) return res.json({ token: crypto.randomBytes(24).toString("base64url"), side: b.side, refCode: newCode(), referrals: 0, position: b.side === "client" ? 1 : null, pollDone: false, inLaunchMetro: false, firstName: b.name.split(" ")[0] });

  const dupe = await one("SELECT 1 FROM waitlist WHERE (($1<>'' AND lower(email)=$1) OR ($2<>'' AND phone=$2)) AND status<>'removed'", [email, phone]);
  // Same answer whoever owns the address, so the form can't be used to look people up.
  if (dupe) throw new HttpError(409, "You're already on the list with that email or phone. We'll be in touch.", "already_joined");

  const s = await waitlistSettings();
  const zip3 = b.zip.slice(0, 3);
  const referrer = b.ref ? await one<{ id: number }>("SELECT id FROM waitlist WHERE ref_code=$1 AND status<>'removed'", [b.ref.toUpperCase()]) : undefined;
  const token = crypto.randomBytes(24).toString("base64url");
  const consentText = [b.consentSms && `SMS: ${CONSENT_SMS}`, b.consentEmail && `Email: ${CONSENT_EMAIL}`].filter(Boolean).join(" | ");
  let row: { id: number } | undefined;
  for (let i = 0; i < 5 && !row; i++) {
    try {
      row = await one(`INSERT INTO waitlist(side,role,name,company,email,phone,zip,zip3,in_launch_metro,services,consent_sms,consent_email,consent_text,consent_at,token_hash,ref_code,referred_by,ip_hash)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
        [b.side, b.role, b.name, b.company, email, phone, b.zip, zip3, s.metro_zip3.includes(zip3), b.side === "provider" ? b.services : [],
          b.consentSms && !!phone, b.consentEmail && !!email, consentText ? `v${CONSENT_VERSION} ${consentText}` : "",
          (b.consentSms && phone) || (b.consentEmail && email) ? new Date() : null, sha256(token), newCode(), referrer?.id ?? null, req.ip ? sha256("w:" + req.ip) : ""]);
    } catch (e: any) {
      if (e?.code !== "23505") throw e;
      if (/waitlist_(email|phone)/.test(e.constraint ?? "")) throw new HttpError(409, "You're already on the list with that email or phone. We'll be in touch.", "already_joined");
      // ref_code clash: try another code
    }
  }
  if (!row) throw new HttpError(500, "Something went wrong. Please try again.", "server_error");
  res.status(201).json({ token, ...(await status(row.id)) });
}));

waitlistPublic.get("/me", h(async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(await status(await byToken(req.get("x-waitlist-token"))));
}));

waitlistPublic.post("/poll", h(async (req, res) => {
  const id = await byToken(req.body?.token);
  const me = await one<{ side: Side }>("SELECT side FROM waitlist WHERE id=$1", [id]);
  const qs = [...POLL[me!.side], ...POLL_OPTIONAL];
  const raw = parse(z.object({ token: z.string(), answers: z.record(z.string(), z.unknown()), interviewOk: z.boolean().optional() }).strict(), req.body);
  const answers: Record<string, string | string[]> = {};
  for (const qn of qs) {
    const v = raw.answers[qn.id];
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    const allowed = (qn.options ?? []).map((x) => x.id);
    if (qn.kind === "text") answers[qn.id] = parse(z.string().trim().max(500), v);
    else if (qn.kind === "one") answers[qn.id] = parse(z.enum(allowed as [string, ...string[]]), v);
    else answers[qn.id] = parse(z.array(z.enum(allowed as [string, ...string[]])).max(allowed.length), v);
  }
  const unknownKeys = Object.keys(raw.answers).filter((k) => !qs.some((qn) => qn.id === k));
  if (unknownKeys.length) throw new HttpError(400, "Unknown question.", "validation");
  await q("UPDATE waitlist SET poll=$1, poll_at=now(), interview_ok=$2 WHERE id=$3", [answers, raw.interviewOk ?? null, id]);
  res.json(await status(id));
}));

/* LP5: free recall check by year / make / model. Public NHTSA data; nothing about the visitor is stored (answers are cached by vehicle). */
const recallLimit = rateLimit({ windowMs: 10 * 60_000, limit: Number(process.env.RECALL_RATE_LIMIT ?? 30), standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many look-ups from this connection. Try again in a few minutes.", code: "rate_limited" } });
waitlistPublic.get("/recalls", recallLimit, h(async (req, res) => {
  const thisYear = new Date().getFullYear() + 1;
  const b = parse(z.object({
    year: z.coerce.number().int().min(1950, "Enter a model year").max(thisYear, "Enter a model year"),
    make: z.string().trim().min(2, "Enter the make, e.g. Freightliner").max(40).regex(/^[\w .&'-]+$/, "Use letters and numbers only"),
    model: z.string().trim().min(1, "Enter the model, e.g. Cascadia").max(40).regex(/^[\w .&'/-]+$/, "Use letters and numbers only"),
  }), req.query);
  const rows = await recallsFor(b.year, b.make, b.model);
  res.set("Cache-Control", "public, max-age=3600");
  res.json({ count: rows.length, recalls: rows.slice(0, 20) });
}));

/* LP11: "Ask us a question". Stored for staff; the contact is used only to answer. Same spam guards as the join form. */
const questionLimit = rateLimit({ windowMs: 60 * 60_000, limit: Number(process.env.QUESTION_RATE_LIMIT ?? 5), standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many questions from this connection. Try again in an hour.", code: "rate_limited" } });
waitlistPublic.post("/question", questionLimit, h(async (req, res) => {
  const b = parse(z.object({
    side: z.enum(["client", "provider"]).default("client"),
    name: z.string().trim().min(2, "Enter your name").max(80),
    contact: z.string().trim().min(5, "Enter an email or phone so we can answer").max(160),
    question: z.string().trim().min(5, "Type your question").max(1000),
    lang: z.enum(["en", "es"]).default("en"),
    website: z.string().max(200).default(""),
  }).strict(), req.body);
  const isPhone = () => { try { return !!normalizePhone(b.contact); } catch { return false; } };
  const looksLikeContact = z.email().safeParse(b.contact).success || isPhone();
  if (!looksLikeContact) throw new HttpError(400, "Enter a valid email or US phone number so we can answer.", "validation");
  if (!b.website) await q("INSERT INTO waitlist_questions(side,name,contact,question,lang,ip_hash) VALUES ($1,$2,$3,$4,$5,$6)",
    [b.side, b.name, b.contact, b.question, b.lang, req.ip ? sha256("q:" + req.ip) : ""]);
  res.status(201).json({ ok: true });
}));

/* ----- Admin > Waitlist (Owner, Operations, Support). Personal details: every export is audited. ----- */
export const waitlistAdmin = Router();
waitlistAdmin.use(requireAdminRole("operations", "support"));

const listFilter = (query: unknown) => parse(z.object({ side: z.enum(["all", "client", "provider"]).default("all"), metro: z.enum(["all", "in", "out"]).default("all"), q: z.string().max(80).default("") }), query);
const LIST_SQL = `SELECT w.id, w.side, w.role, w.name, w.company, w.email, w.phone, w.zip, w.in_launch_metro, w.services, w.consent_sms, w.consent_email,
    w.poll, w.interview_ok, w.status, w.notes, w.ref_code, w.created_at, r.name AS referred_by_name,
    (SELECT count(*) FROM waitlist x WHERE x.referred_by=w.id)::int AS referrals
  FROM waitlist w LEFT JOIN waitlist r ON r.id=w.referred_by
  WHERE w.status<>'removed' AND ($1='all' OR w.side=$1) AND ($2='all' OR w.in_launch_metro=($2='in'))
    AND ($3='' OR w.name ILIKE '%'||$3||'%' OR w.company ILIKE '%'||$3||'%' OR w.email ILIKE '%'||$3||'%' OR w.zip LIKE $3||'%')
  ORDER BY w.created_at DESC`;

waitlistAdmin.get("/", h(async (req, res) => {
  const f = listFilter(req.query);
  res.json(await q(LIST_SQL + " LIMIT 500", [f.side, f.metro, f.q]));
}));

waitlistAdmin.get("/summary", h(async (_req, res) => {
  const s = await waitlistSettings();
  const totals = await one(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE side='client')::int AS clients, count(*) FILTER (WHERE side='provider')::int AS providers,
      count(*) FILTER (WHERE side='provider' AND in_launch_metro)::int AS metro_providers, count(*) FILTER (WHERE side='client' AND in_launch_metro)::int AS metro_clients,
      count(*) FILTER (WHERE referred_by IS NOT NULL)::int AS referred, count(*) FILTER (WHERE poll_at IS NOT NULL)::int AS polled,
      count(*) FILTER (WHERE interview_ok)::int AS interview_ok, count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS last_7d
    FROM waitlist WHERE status<>'removed'`);
  const byRole = await q(`SELECT side, role, count(*)::int n FROM waitlist WHERE status<>'removed' GROUP BY side, role ORDER BY n DESC`);
  // "Vote for your city": sign-ups outside the launch metro, grouped by the first 3 ZIP digits.
  const outside = await q(`SELECT zip3, count(*)::int n, count(*) FILTER (WHERE side='provider')::int providers FROM waitlist
    WHERE status<>'removed' AND NOT in_launch_metro GROUP BY zip3 ORDER BY n DESC LIMIT 15`);
  const poll: Record<string, Record<string, number>> = {};
  for (const side of ["client", "provider"] as Side[]) for (const qn of POLL[side]) {
    const rows = await q(qn.kind === "many"
      ? `SELECT a AS answer, count(*)::int n FROM waitlist, jsonb_array_elements_text(CASE WHEN jsonb_typeof(poll->$1)='array' THEN poll->$1 ELSE '[]'::jsonb END) a WHERE side=$2 AND status<>'removed' GROUP BY a`
      : `SELECT poll->>$1 AS answer, count(*)::int n FROM waitlist WHERE side=$2 AND status<>'removed' AND poll ? $1 GROUP BY 1`, [qn.id, side]);
    poll[`${side}.${qn.id}`] = Object.fromEntries(rows.map((r) => [r.answer, r.n]));
  }
  const wishes = await q(`SELECT name, side, poll->>'wish' AS wish, created_at FROM waitlist WHERE status<>'removed' AND poll ? 'wish' ORDER BY created_at DESC LIMIT 30`);
  res.json({ settings: s, totals, byRole, outside, poll, wishes });
}));

const csvCell = (v: unknown) => {
  let s = v == null ? "" : Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection from typed-in names
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
waitlistAdmin.get("/export.csv", h(async (req, res) => {
  const f = listFilter(req.query);
  const rows = await q(LIST_SQL, [f.side, f.metro, f.q]);
  const cols = ["id", "created_at", "side", "role", "name", "company", "email", "phone", "zip", "in_launch_metro", "services", "consent_sms", "consent_email", "status", "notes", "referrals", "referred_by_name", "interview_ok", "poll"];
  await audit(req.user!.id, "waitlist.export", "waitlist", { rows: rows.length, ...f });
  res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", `attachment; filename="heybigtruck-waitlist-${new Date().toISOString().slice(0, 10)}.csv"`).set("Cache-Control", "no-store");
  res.send([cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(c === "created_at" ? new Date(r[c]).toISOString() : r[c])).join(","))].join("\r\n"));
}));

waitlistAdmin.post("/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ status: z.enum(["new", "contacted", "qualified", "not_a_fit", "removed"]).optional(), notes: z.string().max(1000).optional() }).strict(), req.body);
  const r = await one("UPDATE waitlist SET status=COALESCE($1,status), notes=COALESCE($2,notes) WHERE id=$3 RETURNING id", [b.status ?? null, b.notes ?? null, id]);
  if (!r) throw notFound();
  await audit(req.user!.id, "waitlist.update", `waitlist:${id}`, b);
  res.json({ ok: true });
}));

waitlistAdmin.get("/questions", h(async (_req, res) => {
  res.json(await q("SELECT id, side, name, contact, question, lang, status, staff_note, created_at FROM waitlist_questions WHERE status<>'spam' ORDER BY created_at DESC LIMIT 200"));
}));
waitlistAdmin.post("/questions/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ status: z.enum(["new", "answered", "spam"]).optional(), staff_note: z.string().max(1000).optional() }).strict(), req.body);
  const r = await one("UPDATE waitlist_questions SET status=COALESCE($1,status), staff_note=COALESCE($2,staff_note) WHERE id=$3 RETURNING id", [b.status ?? null, b.staff_note ?? null, id]);
  if (!r) throw notFound();
  await audit(req.user!.id, "waitlist.question", `waitlist_question:${id}`, b);
  res.json({ ok: true });
}));

waitlistAdmin.put("/settings", requireAdminRole(), h(async (req, res) => {
  const b = parse(z.object({
    metro_name: z.string().trim().min(2).max(60), metro_zip3: z.array(z.string().regex(/^\d{3}$/)).min(1).max(40),
    provider_goal: z.number().int().min(1).max(10000), show_counts: z.boolean(), count_threshold: z.number().int().min(0).max(100000),
    beta_text: z.string().trim().max(120),
  }).strict(), req.body);
  await q(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES ('waitlist',$1,$2,now())
           ON CONFLICT (key) DO UPDATE SET value=$1, updated_by=$2, updated_at=now()`, [JSON.stringify(b), req.user!.id]);
  await audit(req.user!.id, "waitlist.settings", "waitlist", b);
  res.json(b);
}));
