import type { SessionUser } from "./auth.ts";
import { one } from "../db.ts";
import { forbidden, notFound } from "./http.ts";

export type RequestRole = "customer" | "provider" | "offered" | "admin";

/**
 * Who is this user to this request?
 * customer = the person who posted it; provider = the business that accepted it;
 * offered = a business that was alerted but hasn't won it (limited view); admin = staff.
 */
export async function requestRole(user: SessionUser, requestId: number): Promise<{ role: RequestRole; req: any }> {
  const req = await one("SELECT * FROM requests WHERE id=$1", [requestId]);
  if (!req) throw notFound("Request not found.");
  if (user.kind === "admin") return { role: "admin", req };
  if (user.kind === "customer" && req.customer_id === user.id) return { role: "customer", req };
  if (user.kind === "provider" && user.provider_id) {
    if (req.accepted_provider_id === user.provider_id) return { role: "provider", req };
    const offer = await one("SELECT 1 FROM request_offers WHERE request_id=$1 AND provider_id=$2 AND notify_at<=now()", [requestId, user.provider_id]);
    if (offer) return { role: "offered", req };
  }
  // Same answer as "not found" so ids can't be probed.
  throw notFound("Request not found.");
}

export function requireRole(have: RequestRole, ...allowed: RequestRole[]) {
  if (!allowed.includes(have)) throw forbidden();
}

/** Rounded location (about 7 miles) shown to providers before they accept. */
export const approx = (v: number) => Math.round(v * 10) / 10;
