import { q, tx } from "../db.ts";
import { conflict, HttpError, notFound } from "./http.ts";
import { audit } from "./auth.ts";
import { config } from "../config.ts";
import { getSettings } from "./settings.ts";
import { enforced, requestRisk } from "./risk.ts";
import { toAdmins, toProvider, toUser } from "./realtime.ts";

/**
 * Approve a quote and pay it (V3). Shared by the customer's own "Pay" button and the dispatcher pay-link (Batch 1).
 * The amount charged is the server's snapshot, never a client value. Demo: simulated card. Live: refused until Stripe is connected.
 */
export async function payQuote(o: { requestId: number; quoteId: number; customerId: number; actorId: number | null; expectedTotalCents: number;
  payLinkId?: number; payerName?: string }) {
  if (!(await getSettings()).payments_enabled) throw new HttpError(409, "In-app payments are turned off right now. Settle the price with the provider.", "payments_off");
  if (!config.demoMode) throw new HttpError(503, "Card payments aren't connected yet.", "payments_off");
  const { requestId: id, quoteId: qid } = o;
  const out = await tx(async (c) => {
    const r = await c.query(`SELECT qt.* FROM requests r JOIN quotes qt ON qt.request_id=r.id
        WHERE r.id=$1 AND r.customer_id=$2 AND qt.id=$3 AND r.status IN ('accepted','on_the_way','in_progress') FOR UPDATE OF qt`, [id, o.customerId, qid]);
    const qt = r.rows[0];
    if (!qt) throw notFound("Quote not found.");
    if (qt.status !== "sent") throw conflict(qt.status === "paid" ? "This quote is already paid." : "This quote was replaced. Please review the new one.");
    if (qt.total_cents !== o.expectedTotalCents) throw conflict("The price changed. Please review the quote again.");
    await c.query("UPDATE quotes SET status='paid', decided_at=now() WHERE id=$1", [qid]);
    await c.query(`INSERT INTO payments(request_id,quote_id,customer_id,provider_id,total_cents,provider_payout_cents,platform_cents,discount_cents,card_brand,card_last4,simulated,pay_link_id,payer_name)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Test card','4242',true,$9,$10)`,
      [id, qid, o.customerId, qt.provider_id, qt.total_cents, qt.provider_payout_cents, qt.platform_cents, qt.discount_cents, o.payLinkId ?? null, o.payerName ?? ""]);
    // Any pay link for this request is finished: the one used is "paid", any other is revoked.
    await c.query("UPDATE pay_links SET status = CASE WHEN id=$2 THEN 'paid' ELSE 'revoked' END, paid_at = CASE WHEN id=$2 THEN now() END WHERE request_id=$1 AND status='active'",
      [id, o.payLinkId ?? 0]);
    const who = o.payLinkId ? ` by ${o.payerName || "the dispatcher"} (pay link)` : "";
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'paid',$2,$3)", [id, o.actorId, `Paid $${(qt.total_cents / 100).toFixed(2)} in the app${who}`]);
    return qt;
  });
  await audit(o.actorId, o.payLinkId ? "payment.paid_by_link" : "payment.paid", `request:${id}`, { quoteId: qid, total: out.total_cents, simulated: true, payLinkId: o.payLinkId ?? null });
  // S10: high-risk job (enforce mode) -> the payment goes through, the provider's payout waits for a review.
  const risk = (await requestRisk([id])).get(id);
  if (await enforced(risk, "hold")) {
    await q("UPDATE payments SET payout_hold=true, hold_reason=$2 WHERE request_id=$1", [id, ("Risk " + risk!.score + ": " + risk!.flags.map((f) => f.label).join("; ")).slice(0, 300)]);
    toAdmins("risk", { requestId: id });
  }
  toProvider(out.provider_id, "request", { requestId: id });
  if (o.payLinkId) toUser(o.customerId, "request", { requestId: id });
  toAdmins("request", { requestId: id });
  return out;
}
