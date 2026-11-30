import type pg from "pg";
import { ACCEPT_WINDOW_SEC } from "../../shared/constants.ts";
import { q, tx } from "../db.ts";
import { milesSql } from "./geo.ts";
import { toAdmins, toProviderAt, toUser, toProvider } from "./realtime.ts";

/**
 * Finds approved, paying (or trial) providers who offer the service and cover the location,
 * then creates offers. Premium is alerted first, then Pro, then Basic (delays come from plans).
 */
export async function createOffers(c: pg.PoolClient, req: { id: number; service: string; lat: number; lng: number; urgency: "urgent" | "planned"; mode: "quick" | "direct"; target_provider_id: number | null }) {
  const delayCol = req.urgency === "urgent" ? "alert_delay_urgent_sec" : "alert_delay_planned_sec";
  const dist = milesSql("$2", "$3", "p.");
  const params: unknown[] = [req.service, req.lat, req.lng, req.id];
  let where = `p.status='approved' AND p.subscription IN ('trial','active') AND $1 = ANY(p.categories)
               AND ${dist} <= LEAST(p.radius_miles, pl.radius_miles)`;
  let delay = `make_interval(secs => pl.${delayCol})`;
  // Direct requests go to one provider. $1 must still be referenced, or Postgres can't type it ("could not determine data type of parameter $1").
  if (req.mode === "direct") { where = `p.id = $5 AND p.status='approved' AND $1::text IS NOT NULL`; params.push(req.target_provider_id); delay = "interval '0'"; }
  const rows = await c.query(
    `INSERT INTO request_offers(request_id,provider_id,notify_at,distance_miles)
       SELECT $4, p.id, now() + ${delay}, ${dist}
         FROM providers p JOIN plans pl ON pl.tier=p.tier
        WHERE ${where}
     RETURNING provider_id, notify_at, distance_miles`, params);
  return rows.rows as { provider_id: number; notify_at: Date; distance_miles: number }[];
}

export function alertProviders(requestId: number, offers: { provider_id: number; notify_at: Date }[]) {
  for (const o of offers) toProviderAt(o.provider_id, new Date(o.notify_at), "offer", { requestId });
  toAdmins("request", { requestId });
}

export const expiresFor = (urgency: "urgent" | "planned") => new Date(Date.now() + ACCEPT_WINDOW_SEC[urgency] * 1000);

/** Marks open requests whose window has passed as expired. Runs every 15 seconds. */
export async function sweepExpired() {
  const rows = await tx(async (c) => {
    const r = await c.query(`UPDATE requests SET status='expired' WHERE status='open' AND expires_at <= now() RETURNING id, customer_id`);
    if (r.rows.length) {
      const ids = r.rows.map((x) => x.id);
      await c.query(`UPDATE request_offers SET status='expired' WHERE request_id = ANY($1) AND status='pending'`, [ids]);
      await c.query(`INSERT INTO request_events(request_id,status,note) SELECT unnest($1::int[]), 'expired', 'No provider accepted in time'`, [ids]);
    }
    return r.rows as { id: number; customer_id: number }[];
  });
  for (const r of rows) { toUser(r.customer_id, "request", { requestId: r.id }); toAdmins("request", { requestId: r.id }); }
  return rows.length;
}

export function startSweeper() {
  const t = setInterval(() => sweepExpired().catch((e) => console.error("sweep", e)), 15_000);
  t.unref?.();
}

export async function notifyTaken(requestId: number, winner: number) {
  const others = await q<{ provider_id: number }>(`SELECT provider_id FROM request_offers WHERE request_id=$1 AND provider_id<>$2`, [requestId, winner]);
  for (const o of others) toProvider(o.provider_id, "taken", { requestId });
}
