import { q } from "../db.ts";
import { toAdmins } from "./realtime.ts";
import { getSettings } from "./settings.ts";

/**
 * S10 "risk score lite". Every signal from S1-S9 is a row in risk_flags. A score is the sum of the weights of the
 * OPEN flags (admin-editable in Settings), capped at 100. Clearing a flag in Admin > Risk removes its points.
 *
 *   0-39 allow · 40-69 extra check (label only for now) · 70-84 hold payout + review · 85+ block NEW requests/offers
 *
 * Rule from the stress test: a live roadside job is never blocked. Blocks only stop new requests and new accepts;
 * a job already under way always finishes. In "shadow" mode (default) nothing is enforced, scores are only shown.
 */
export type RiskKind =
  | "offapp_chat" | "link" | "lookalike_link" | "location_mismatch" | "no_gps" | "gps_jump" | "arrival_far" | "arrival_no_gps"
  | "price_jump" | "customer_report" | "provider_report" | "late_cancel" | "shared_device" | "shared_ip" | "shared_phone"
  | "reused_blocked" | "usdot_clash" | "new_account";

export const RISK_LABEL: Record<RiskKind, string> = {
  offapp_chat: "Chat tried to move the job off the app", link: "Outside link in chat", lookalike_link: "Look-alike HeyBigTruck link (phishing)",
  location_mismatch: "Pin far from the customer's phone", no_gps: "Request posted without phone location", gps_jump: "Impossible jumps in live location",
  arrival_far: "Arrived far from the job pin", arrival_no_gps: "Arrived with no phone location", price_jump: "Price raised well above the first quote",
  customer_report: "Customer reported a problem", provider_report: "Provider reported the customer", late_cancel: "Cancelled after the provider was on the way",
  shared_device: "Customer and provider share a device", shared_ip: "Customer and provider share an internet connection", shared_phone: "Customer and provider share a phone number",
  reused_blocked: "Sign-up reuses a blocked phone, email or device", usdot_clash: "USDOT number used by another provider", new_account: "Brand-new account",
};

export interface FlagInput { requestId?: number | null; providerId?: number | null; userId?: number | null; detail?: string }

/** Adds a flag (once per kind per job and subject). Returns true when it was new. */
export async function addFlag(kind: RiskKind, f: FlagInput): Promise<boolean> {
  const r = await q(`INSERT INTO risk_flags(kind,request_id,provider_id,user_id,detail) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`,
    [kind, f.requestId ?? null, f.providerId ?? null, f.userId ?? null, (f.detail ?? "").slice(0, 300)]);
  if (r.length) toAdmins("risk", { kind, requestId: f.requestId ?? null });
  return r.length > 0;
}

export type Band = "allow" | "extra_check" | "hold" | "block";
export const band = (score: number): Band => score >= 85 ? "block" : score >= 70 ? "hold" : score >= 40 ? "extra_check" : "allow";
export const BAND_LABEL: Record<Band, string> = { allow: "Allow", extra_check: "Extra check", hold: "Hold payout + review", block: "Block new activity" };

export interface Risk { score: number; band: Band; flags: { kind: string; label: string; points: number; detail: string }[] }

async function scoreBy(column: "request_id" | "provider_id" | "user_id", ids: number[]): Promise<Map<number, Risk>> {
  const out = new Map<number, Risk>();
  if (!ids.length) return out;
  const { risk_weights: w } = await getSettings();
  const rows = await q(`SELECT ${column} AS sid, kind, detail FROM risk_flags WHERE ${column} = ANY($1) AND status='open' ORDER BY created_at`, [ids]);
  for (const id of ids) out.set(id, { score: 0, band: "allow", flags: [] });
  for (const r of rows) {
    const risk = out.get(r.sid)!;
    const points = Number(w[r.kind] ?? 0);
    risk.flags.push({ kind: r.kind, label: RISK_LABEL[r.kind as RiskKind] ?? r.kind, points, detail: r.detail });
    risk.score = Math.min(100, risk.score + points);
  }
  for (const r of out.values()) r.band = band(r.score);
  return out;
}
export const requestRisk = (ids: number[]) => scoreBy("request_id", ids);
export const providerRisk = (ids: number[]) => scoreBy("provider_id", ids);
export const userRisk = (ids: number[]) => scoreBy("user_id", ids);

/** True when enforcement is on and the subject's score is in the given band or higher. */
export async function enforced(r: Risk | undefined, at: "hold" | "block") {
  if (!r) return false;
  const s = await getSettings();
  if (s.risk_mode !== "enforce") return false;
  return at === "block" ? r.score >= 85 : r.score >= 70;
}

/** S10: a held payout can't sit forever (honest providers live on cash flow). Released automatically after the max. */
export async function releaseOverdueHolds() {
  const { payout_hold_max_hours: h } = await getSettings();
  const rows = await q(`UPDATE payments SET payout_hold=false, hold_reason=hold_reason || ' (auto-released after ' || $1::text || 'h)'
     WHERE payout_hold AND created_at < now() - make_interval(hours => $1::int) RETURNING id, request_id`, [h]);
  for (const r of rows) await q("INSERT INTO audit_log(actor_id,action,target) VALUES (NULL,'payout.auto_release',$1)", ["payment:" + r.id]);
  return rows.length;
}
