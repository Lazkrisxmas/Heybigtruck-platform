import { z } from "zod";
import type { PoolClient } from "pg";
import { config } from "../config.ts";
import { bad, conflict, HttpError, notFound } from "./http.ts";
import { PAY_METHOD_IDS } from "../../shared/constants.ts";
import { getSettings } from "./settings.ts";

/**
 * Protected Payment (handoff H11/H15/H16). One place that records a payment for a quote, whoever pays
 * (the driver in the app, or the dispatcher from a pay link).
 *
 * Demo: every method is simulated; no card or bank data is collected.
 * Live: refused until Stripe Connect is set up with Kris's account (STRIPE_SECRET_KEY + provider payout accounts).
 * Fleet money codes and splits were removed (LP15, Kris Dec 11): only card, Apple Pay, Google Pay and bank (ACH).
 * Admin keeps its money-code check screen only for payments recorded before the change.
 */
export const payBody = z.object({
  expectedTotalCents: z.number().int().min(0),
  method: z.enum(PAY_METHOD_IDS, { message: "Pay by card, Apple Pay, Google Pay or bank (ACH)." }).default("card"),
});
export type PayBody = z.infer<typeof payBody>;

const SIM: Record<string, { brand: string; last4: string }> = {
  card: { brand: "Test card", last4: "4242" }, apple_pay: { brand: "Apple Pay (test)", last4: "4242" },
  google_pay: { brand: "Google Pay (test)", last4: "4242" }, ach: { brand: "Bank account (test)", last4: "6789" },
};

export async function assertPaymentsOpen() {
  if (!(await getSettings()).payments_enabled) throw new HttpError(409, "In-app payments are turned off right now. Settle the price with the provider.", "payments_off");
  if (!config.demoMode) throw new HttpError(503, "Card payments aren't connected yet.", "payments_off");
}

/**
 * Locks the quote, checks the price the payer saw, and records the payment. Caller runs this in a transaction.
 * `where` must already restrict the quote to what this payer may pay (own request, or the pay link's quote).
 */
export async function recordPayment(c: PoolClient, opts: { requestId: number; quoteId: number; customerId: number; payer: "customer" | "dispatcher"; payerName: string;
  actorId: number | null; body: PayBody }) {
  const { requestId, quoteId, body: b } = opts;
  const r = await c.query(`SELECT qt.* FROM requests r JOIN quotes qt ON qt.request_id=r.id
      WHERE r.id=$1 AND r.customer_id=$2 AND qt.id=$3 AND r.status IN ('accepted','on_the_way','in_progress') FOR UPDATE OF qt`, [requestId, opts.customerId, quoteId]);
  const qt = r.rows[0];
  if (!qt) throw notFound("Quote not found.");
  if (qt.status !== "sent") throw conflict(qt.status === "paid" ? "This quote is already paid." : "This quote was replaced. Please review the new one.");
  if (qt.total_cents !== b.expectedTotalCents) throw conflict("The price changed. Please review the quote again.");

  const { brand, last4 } = SIM[b.method];
  const parts = [{ method: b.method, cents: qt.total_cents, label: brand }];
  await c.query("UPDATE quotes SET status='paid', decided_at=now() WHERE id=$1", [quoteId]);
  const pay = await c.query(`INSERT INTO payments(request_id,quote_id,customer_id,provider_id,total_cents,provider_payout_cents,platform_cents,discount_cents,card_brand,card_last4,simulated,
        method,status,payer,payer_name,parts,money_code_secret,payout_hold,hold_reason)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
    [requestId, quoteId, opts.customerId, qt.provider_id, qt.total_cents, qt.provider_payout_cents, qt.platform_cents, qt.discount_cents, brand, last4,
     b.method, "paid", opts.payer, opts.payerName.slice(0, 80), JSON.stringify(parts), null, false, ""]);
  const who = opts.payer === "dispatcher" ? ` by dispatcher ${opts.payerName}` : "";
  await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,$2,$3,$4)", [requestId, "paid", opts.actorId,
    `Paid $${(qt.total_cents / 100).toFixed(2)} with Protected Payment${who}`]);
  // Any open pay link for this job is done now.
  await c.query("UPDATE pay_links SET revoked_at=now() WHERE request_id=$1 AND paid_at IS NULL AND revoked_at IS NULL", [requestId]);
  return { paymentId: pay.rows[0].id as number, quote: qt, pending: false };
}
