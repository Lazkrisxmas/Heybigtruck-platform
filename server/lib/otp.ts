import crypto from "node:crypto";
import { config } from "../config.ts";
import { one, q } from "../db.ts";
import { HttpError, sha256Code } from "./otp-util.ts";

export interface Challenge { challenge: string; demoCode?: string; sentTo: string }

/**
 * Creates a one-time code. In demo mode the code is returned so the screen can show it.
 * In live mode it is texted (Twilio) — and never returned.
 */
export async function startOtp(opts: { purpose: "signup" | "signin"; userId?: number; phone?: string; sendTo: string; payload?: object }): Promise<Challenge> {
  const challenge = crypto.randomBytes(24).toString("base64url");
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const expires = new Date(Date.now() + config.otpMinutes * 60_000);
  await q("INSERT INTO otp_codes(challenge,user_id,phone,purpose,code_hash,payload,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [challenge, opts.userId ?? null, opts.phone ?? null, opts.purpose, sha256Code(challenge, code), opts.payload ?? {}, expires]);
  const masked = opts.sendTo.includes("@") ? opts.sendTo.replace(/^(.).*(@.*)$/, "$1•••$2") : "•••" + opts.sendTo.slice(-4);
  if (config.demoMode) return { challenge, demoCode: code, sentTo: masked };
  await sendText(opts.sendTo, `Your HeyBigTruck code is ${code}. It expires in ${config.otpMinutes} minutes. HeyBigTruck staff will never call or text to ask for this code. Don't share it.`);
  return { challenge, sentTo: masked };
}

export async function sendText(to: string, body: string) {
  const { sid, token } = config.twilio;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) throw new HttpError(503, "Text messages are not set up yet. Please contact support.", "sms_unavailable");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  if (!r.ok) throw new HttpError(502, "We couldn't send the code. Please try again.", "sms_failed");
}

/** Checks a code. Locks the challenge after too many wrong tries. Returns the stored row on success. */
export async function checkOtp(challenge: string, code: string, consume = true) {
  const row = await one("SELECT * FROM otp_codes WHERE challenge=$1", [challenge]);
  if (!row || row.consumed_at || new Date(row.expires_at) < new Date()) throw new HttpError(400, "This code has expired. Request a new one.", "otp_expired");
  if (row.attempts >= config.otpMaxAttempts) throw new HttpError(429, "Too many wrong codes. Request a new one.", "otp_locked");
  if (!crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256Code(challenge, code)))) {
    await q("UPDATE otp_codes SET attempts=attempts+1 WHERE id=$1", [row.id]);
    throw new HttpError(400, "That code isn't right.", "otp_wrong");
  }
  if (!consume) return row;
  const used = await one("UPDATE otp_codes SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL RETURNING id", [row.id]);
  if (!used) throw new HttpError(400, "This code was already used.", "otp_used");
  return row;
}

/** F9: at most N codes per phone number per hour, whatever IP or device asks (stops text-bombing and code farming). */
export async function phoneCodeLimit(phone: string, perHour = Number(process.env.OTP_PER_PHONE_HOUR ?? 5)) {
  const r = await one<{ n: number }>(`SELECT count(*)::int n FROM otp_codes WHERE phone=$1 AND created_at > now() - interval '1 hour'`, [phone]);
  if ((r?.n ?? 0) >= perHour) throw new HttpError(429, "Too many codes for this number. Please wait an hour and try again.", "otp_phone_limit");
}

/** A challenge that looks real but can never be verified. Used so the answer doesn't reveal whether a number has an account. */
export function decoyChallenge(sendTo: string): Challenge {
  const challenge = crypto.randomBytes(24).toString("base64url");
  const masked = "•••" + sendTo.slice(-4);
  return config.demoMode ? { challenge, demoCode: String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"), sentTo: masked } : { challenge, sentTo: masked };
}
