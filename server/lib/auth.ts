import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { config } from "../config.ts";
import { one, q } from "../db.ts";
import { HttpError, forbidden } from "./http.ts";

export type Kind = "customer" | "provider" | "admin";
export interface SessionUser {
  id: number; kind: Kind; name: string; email: string | null; phone: string | null;
  admin_role: string | null; provider_id: number | null; provider_role: string | null; company: string; is_demo: boolean;
}
declare global { namespace Express { interface Request { user?: SessionUser } } }

export const SID = "hbt_sid";
export const DEV = "hbt_dev";
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const cookieBase = () => ({ httpOnly: true, sameSite: "lax" as const, secure: config.isProd, path: "/" });

/** US phone numbers only for launch. Returns +1XXXXXXXXXX or throws. */
export function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  if (ten.length !== 10 || /^[01]/.test(ten)) throw new HttpError(400, "Enter a valid US mobile number.", "bad_phone");
  return "+1" + ten;
}

/** Admin sessions last 12 hours (F9); everyone else uses the normal session length. */
export async function createSession(res: Response, userId: number, kind?: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const k = kind ?? (await one<{ kind: string }>("SELECT kind FROM users WHERE id=$1", [userId]))?.kind;
  const expires = new Date(Date.now() + (k === "admin" ? 12 * 3600e3 : config.sessionDays * 864e5));
  await q("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,$3)", [sha256(token), userId, expires]);
  res.cookie(SID, token, { ...cookieBase(), expires });
}

export async function destroySession(req: Request, res: Response) {
  const t = req.cookies?.[SID];
  if (t) await q("DELETE FROM sessions WHERE token_hash=$1", [sha256(t)]);
  res.clearCookie(SID, cookieBase());
}

/** A stable random id per browser, used for "new device needs a code". */
export function deviceId(req: Request, res: Response): string {
  let d = req.cookies?.[DEV];
  if (!d || !/^[A-Za-z0-9_-]{20,64}$/.test(d)) {
    d = crypto.randomBytes(24).toString("base64url");
    res.cookie(DEV, d, { ...cookieBase(), maxAge: 365 * 864e5 });
  }
  return d;
}
export async function isTrustedDevice(userId: number, dev: string) {
  return !!(await one("SELECT 1 FROM trusted_devices WHERE user_id=$1 AND device_hash=$2", [userId, sha256(dev)]));
}
export async function trustDevice(userId: number, dev: string) {
  await q("INSERT INTO trusted_devices(user_id,device_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING", [userId, sha256(dev)]);
}

/**
 * S9: remembers hashed sign-in footprints (IP and browser id) so staff can spot one person running both sides of a job,
 * or a banned account coming back. Hashes only; never shown to customers or providers. Demo sign-ins are skipped.
 */
export async function recordSignals(userId: number, req: Request, res: Response) {
  const pairs: [string, string][] = [["device", sha256("d:" + deviceId(req, res))]];
  if (req.ip) pairs.push(["ip", sha256("i:" + req.ip)]);
  for (const [kind, hash] of pairs)
    await q(`INSERT INTO user_signals(user_id,kind,value_hash) VALUES ($1,$2,$3) ON CONFLICT (user_id,kind,value_hash) DO UPDATE SET last_seen=now()`, [userId, kind, hash]);
}

/** Loads req.user from the session cookie. Blocked users are signed out. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  try {
    const t = req.cookies?.[SID];
    if (t && typeof t === "string" && t.length < 100) {
      const u = await one<SessionUser & { blocked: boolean }>(
        `SELECT u.id,u.kind,u.name,u.email,u.phone,u.admin_role,u.provider_id,u.provider_role,u.company,u.is_demo,u.blocked,u.locale,u.fleet_size,u.dispatcher_name,u.dispatcher_phone,u.dispatcher_email,(u.sms_alerts_consent_at IS NOT NULL) AS sms_alerts
           FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()`, [sha256(t)]);
      if (u && !u.blocked) { const { blocked: _b, ...rest } = u; req.user = rest; }
    }
    next();
  } catch (e) { next(e); }
}

export const requireUser = (req: Request, _res: Response, next: NextFunction) =>
  req.user ? next() : next(new HttpError(401, "Please sign in.", "unauthenticated"));

export const requireKind = (...kinds: Kind[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(new HttpError(401, "Please sign in.", "unauthenticated"));
  if (!kinds.includes(req.user.kind)) return next(forbidden());
  next();
};

export const requireAdminRole = (...roles: string[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user || req.user.kind !== "admin") return next(forbidden());
  if (req.user.admin_role !== "owner" && !roles.includes(req.user.admin_role ?? "")) return next(forbidden("Your admin role can't do this."));
  next();
};

export const requireProviderRole = (...roles: string[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user || req.user.kind !== "provider") return next(forbidden());
  if (!roles.includes(req.user.provider_role ?? "")) return next(forbidden("Your team role can't do this."));
  next();
};

/**
 * CSRF guard: state-changing API calls must carry our custom header (browsers can't add it cross-site
 * without CORS, which we don't allow) and, when present, an Origin matching this host.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.get("x-hbt") !== "1") return next(forbidden("Missing request header."));
  const origin = req.get("origin");
  if (origin) {
    try { if (new URL(origin).host !== req.get("host")) return next(forbidden("Cross-site request blocked.")); }
    catch { return next(forbidden("Bad origin.")); }
  }
  next();
}

export async function audit(actorId: number | null, action: string, target = "", details: object = {}) {
  await q("INSERT INTO audit_log(actor_id,action,target,details) VALUES ($1,$2,$3,$4)", [actorId, action, target, details]);
}
