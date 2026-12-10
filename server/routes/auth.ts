import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.ts";
import { one, q, tx } from "../db.ts";
import { bad, forbidden, h, HttpError, parse } from "../lib/http.ts";
import { audit, createSession, destroySession, deviceId, isTrustedDevice, normalizePhone, recordSignals, sha256, trustDevice } from "../lib/auth.ts";
import { addFlag } from "../lib/risk.ts";
import { checkOtp, decoyChallenge, phoneCodeLimit, startOtp } from "../lib/otp.ts";
import { BUSINESS_TYPES, PILOT_BUSINESS_TYPES } from "../../shared/constants.ts";
import { getSettings } from "../lib/settings.ts";

export const authRouter = Router();

const limit = Number(process.env.AUTH_RATE_LIMIT ?? 30);
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many tries. Please wait a few minutes and try again.", code: "rate_limited" } });
const verifyLimiter = rateLimit({ windowMs: 15 * 60_000, limit: limit * 2, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many tries. Please wait a few minutes and try again.", code: "rate_limited" } });

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 11);
const name = z.string().trim().min(2).max(80);
const password = z.string().min(10, "Password must be at least 10 characters").max(200);

/** Customers: phone + text code. Sign-up and sign-in both send a code (the phone is the key). */
authRouter.post("/customer/start", authLimiter, h(async (req, res) => {
  const body = parse(z.object({ phone: z.string().max(30), name: name.optional(), company: z.string().trim().max(80).optional() }), req.body);
  const phone = normalizePhone(body.phone);
  if (await one("SELECT 1 FROM blocked_phones WHERE phone=$1", [phone])) throw forbidden("This phone number can't be used on HeyBigTruck.");
  await phoneCodeLimit(phone);
  const existing = await one("SELECT id, kind, blocked FROM users WHERE phone=$1", [phone]);
  if (existing) {
    if (existing.blocked) throw forbidden("This account is blocked. Contact support.");
    // A provider or staff number: answer exactly like a normal number (no hint that staff use it). The code can never work here.
    if (existing.kind !== "customer") return res.json(decoyChallenge(phone));
    return res.json(await startOtp({ purpose: "signin", userId: existing.id, phone, sendTo: phone }));
  }
  // F9: a number with no account gets the same answer as a known one (a code). The name is asked after the code is confirmed,
  // so nobody can test which phone numbers have HeyBigTruck accounts.
  res.json(await startOtp({ purpose: "signup", phone, sendTo: phone, payload: { kind: "customer", name: body.name ?? null, company: body.company ?? "" } }));
}));

/** Providers: business sign-up. Creates the business as "pending approval" after the phone code is confirmed. */
authRouter.post("/provider/signup", authLimiter, h(async (req, res) => {
  const b = parse(z.object({
    businessName: z.string().trim().min(2).max(100),
    businessType: z.enum(BUSINESS_TYPES),
    name, email: z.string().trim().toLowerCase().email().max(120), phone: z.string().max(30), password,
  }), req.body);
  const phone = normalizePhone(b.phone);
  // D3 pilot: Repair, Tires and Towing businesses only.
  if (!(PILOT_BUSINESS_TYPES as readonly string[]).includes(b.businessType) && !(await getSettings()).extra_services_enabled)
    throw new HttpError(400, "HeyBigTruck is signing up repair shops, mobile mechanics, tire shops and towing companies right now.", "service_unavailable");
  if (await one("SELECT 1 FROM blocked_phones WHERE phone=$1", [phone])) throw forbidden("This phone number can't be used on HeyBigTruck.");
  if (await one("SELECT 1 FROM users WHERE email=$1 OR phone=$2", [b.email, phone])) throw new HttpError(409, "An account with this email or phone already exists. Please sign in.", "exists");
  await phoneCodeLimit(phone);
  const hash = await bcrypt.hash(b.password, 11);
  res.json(await startOtp({ purpose: "signup", phone, sendTo: phone,
    payload: { kind: "provider", name: b.name, email: b.email, businessName: b.businessName, businessType: b.businessType, hash } }));
}));

/** Providers and admins: email + password, then a code on any new device. */
authRouter.post("/staff/signin", authLimiter, h(async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().max(120), password: z.string().max(200) }), req.body);
  const u = await one("SELECT id, kind, phone, email, password_hash, blocked FROM users WHERE email=$1 AND kind IN ('provider','admin')", [b.email]);
  // Always run bcrypt so response time doesn't reveal whether the email exists.
  const ok = await bcrypt.compare(b.password, u?.password_hash ?? DUMMY_HASH);
  if (!u || !ok) throw new HttpError(401, "Email or password is wrong.", "bad_credentials");
  if (u.blocked) throw forbidden("This account is blocked. Contact support.");
  const dev = deviceId(req, res);
  // F9: HeyBigTruck staff always need a code, even on a known device. Providers skip it on a trusted device.
  if (u.kind === "provider" && await isTrustedDevice(u.id, dev)) {
    await createSession(res, u.id, u.kind);
    await recordSignals(u.id, req, res);
    return res.json({ signedIn: true });
  }
  if (u.phone) await phoneCodeLimit(u.phone);
  res.json(await startOtp({ purpose: "signin", userId: u.id, phone: u.phone ?? undefined, sendTo: u.phone ?? u.email }));
}));

authRouter.post("/verify", verifyLimiter, h(async (req, res) => {
  const b = parse(z.object({ challenge: z.string().min(10).max(100), code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
    name: name.optional(), company: z.string().trim().max(80).optional() }), req.body);
  const peek = await checkOtp(b.challenge, b.code, false);
  // New customer who started with only a phone: the code is right, now ask for a name (the code stays valid).
  if (peek.purpose === "signup" && peek.payload?.kind === "customer" && !peek.payload.name && !b.name) return res.json({ needsName: true });
  const row = await checkOtp(b.challenge, b.code);
  if (row.purpose === "signup" && row.payload?.kind === "customer" && !row.payload.name) row.payload = { ...row.payload, name: b.name, company: b.company ?? "" };
  let userId: number = row.user_id;
  if (row.purpose === "signup") {
    const p = row.payload;
    userId = await tx(async (c) => {
      const clash = await c.query("SELECT 1 FROM users WHERE phone=$1 OR ($2::text IS NOT NULL AND email=$2)", [row.phone, p.email ?? null]);
      if (clash.rowCount) throw new HttpError(409, "An account with this phone or email already exists. Please sign in.", "exists");
      if (p.kind === "customer") {
        const u = await c.query("INSERT INTO users(kind,name,phone,company,phone_verified_at,sms_consent_at) VALUES ('customer',$1,$2,$3,now(),now()) RETURNING id", [p.name, row.phone, p.company ?? ""]);
        return u.rows[0].id;
      }
      // New provider: starts on a 30-day free trial of Pro and waits for admin approval.
      const pr = await c.query(
        `INSERT INTO providers(name,business_type,lat,lng,status,tier,trial_ends_at,subscription)
         VALUES ($1,$2,32.7767,-96.797,'pending','pro', now() + interval '30 days','trial') RETURNING id`, [p.businessName, p.businessType]);
      const u = await c.query(
        `INSERT INTO users(kind,name,email,phone,password_hash,provider_id,provider_role,company,phone_verified_at,sms_consent_at)
         VALUES ('provider',$1,$2,$3,$4,$5,'owner',$6,now(),now()) RETURNING id`, [p.name, p.email, row.phone, p.hash, pr.rows[0].id, p.businessName]);
      return u.rows[0].id;
    });
    await audit(userId, "signup", `user:${userId}`, { kind: row.payload.kind });
    await checkReuse(userId, row.phone, row.payload?.email ?? null, req, res);
  }
  const u = await one("SELECT id, kind, blocked FROM users WHERE id=$1", [userId]);
  if (!u || u.blocked) throw forbidden("This account is blocked. Contact support.");
  await trustDevice(userId, deviceId(req, res));
  await createSession(res, userId, u.kind);
  await recordSignals(userId, req, res);
  res.json({ signedIn: true, kind: u.kind });
}));

/** S9: a new account that reuses a blocked phone, email or device goes to the admin Risk queue (not blocked: phones get recycled). */
async function checkReuse(userId: number, phone: string | null, email: string | null, req: any, res: any) {
  const dev = sha256("d:" + deviceId(req, res));
  const hit = await one(`SELECT
      EXISTS (SELECT 1 FROM blocked_phones WHERE phone=$1) AS phone,
      EXISTS (SELECT 1 FROM users WHERE blocked AND id<>$4 AND (($1::text IS NOT NULL AND phone=$1) OR ($2::text IS NOT NULL AND email=$2))) AS account,
      EXISTS (SELECT 1 FROM user_signals s JOIN users b ON b.id=s.user_id WHERE b.blocked AND s.kind='device' AND s.value_hash=$3) AS device`, [phone, email, dev, userId]);
  const why = [hit?.phone && "blocked phone", hit?.account && "blocked account's phone or email", hit?.device && "device used by a blocked account"].filter(Boolean).join(", ");
  if (!why) return;
  const u = await one("SELECT kind, provider_id FROM users WHERE id=$1", [userId]);
  await addFlag("reused_blocked", u?.kind === "provider" ? { providerId: u.provider_id, detail: why } : { userId, detail: why });
}

authRouter.post("/signout", h(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

/** Demo picker: only when DEMO_MODE is on (never in live), and only for sample accounts. */
authRouter.get("/demo-users", h(async (_req, res) => {
  if (!config.demoMode) throw forbidden("Demo sign-in is off.");
  res.json(await q(`SELECT u.id, u.kind, u.name, u.company, u.admin_role, u.provider_role, p.tier, p.status AS provider_status, p.business_type
                      FROM users u LEFT JOIN providers p ON p.id=u.provider_id
                     WHERE u.is_demo AND NOT u.blocked ORDER BY u.kind, p.tier NULLS FIRST, u.name`));
}));

authRouter.post("/demo", authLimiter, h(async (req, res) => {
  if (!config.demoMode) throw forbidden("Demo sign-in is off.");
  const { userId } = parse(z.object({ userId: z.number().int().positive() }), req.body);
  const u = await one("SELECT id FROM users WHERE id=$1 AND is_demo AND NOT blocked", [userId]);
  if (!u) throw forbidden("Not a demo account.");
  await createSession(res, u.id);
  res.json({ signedIn: true });
}));
