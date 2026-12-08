import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { one, q, tx } from "../db.ts";
import { h, HttpError, notFound, parse } from "../lib/http.ts";
import { assertPaymentsOpen, payBody, recordPayment } from "../lib/payments.ts";
import { afterPayment, receiptFor, sendCsv } from "./customer.ts";

/**
 * H10: the dispatcher's pay page. No account: the link itself is the key.
 * - 32 random bytes; only the SHA-256 is stored. Expires after 24 hours; one payment; revoked when a new link is sent,
 *   when the quote is replaced, or when someone pays in the app.
 * - Shows only what a dispatcher needs to approve the spend: provider, service, truck (Unit # / VIN), price. Never the
 *   driver's phone or exact location.
 */
export const payLinkRouter = Router();
payLinkRouter.use(rateLimit({ windowMs: 60_000, limit: Number(process.env.PAYLINK_RATE_LIMIT ?? 60), standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many tries. Wait a minute.", code: "rate_limited" } }));

const tokenParam = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
async function linkFor(raw: string) {
  const token = parse(tokenParam, raw);
  const l = await one("SELECT * FROM pay_links WHERE token_hash=$1", [crypto.createHash("sha256").update(token).digest("hex")]);
  if (!l) throw notFound("This payment link isn't valid. Ask the driver to send a new one.");
  return l;
}

payLinkRouter.get("/:token", h(async (req, res) => {
  const l = await linkFor(req.params.token as string);
  const r = await one(`SELECT r.id, r.service, r.truck_type, r.truck_details, r.vin, r.unit_number, r.status, r.customer_id, split_part(u.name,' ',1) AS driver_first_name, u.company,
      p.name AS provider_name, p.city AS provider_city, p.state AS provider_state, (p.docs_status='approved') AS provider_verified
      FROM requests r JOIN users u ON u.id=r.customer_id LEFT JOIN providers p ON p.id=r.accepted_provider_id WHERE r.id=$1`, [l.request_id]);
  if (l.paid_at) {
    const rc = await receiptFor(l.request_id, r.customer_id);
    res.json({ state: "paid", receipt: rc && { receipt_no: rc.receipt_no, payment: { total_cents: rc.payment.total_cents, card_brand: rc.payment.card_brand, status: rc.payment.status, created_at: rc.payment.created_at, simulated: rc.payment.simulated, payer_name: rc.payment.payer_name } },
      job: publicJob(r) });
    return;
  }
  const quote = await one(`SELECT id, status, quote_cents, markup_percent, markup_cents, fee_cents, discount_cents, discounts, total_cents, provider_payout_cents, note, jump_percent
      FROM quotes WHERE id=$1`, [l.quote_id]);
  const state = l.revoked_at ? "revoked" : new Date(l.expires_at) < new Date() ? "expired" : quote?.status !== "sent" ? "replaced" : "open";
  if (state === "open" && !l.opened_at) await q("UPDATE pay_links SET opened_at=now() WHERE id=$1", [l.id]);
  const { provider_payout_cents: _p, ...q2 } = quote ?? {};
  res.json({ state, expires_at: l.expires_at, sent_to_name: l.sent_to_name, job: publicJob(r), quote: state === "open" ? q2 : null });
}));
const publicJob = (r: any) => r && ({ id: r.id, service: r.service, truck_type: r.truck_type, truck_details: r.truck_details, vin: r.vin, unit_number: r.unit_number,
  driver_first_name: r.driver_first_name, company: r.company, provider_name: r.provider_name, provider_city: r.provider_city, provider_state: r.provider_state, provider_verified: r.provider_verified });

payLinkRouter.post("/:token/pay", h(async (req, res) => {
  const l = await linkFor(req.params.token as string);
  const b = parse(payBody.extend({ payerName: z.string().trim().min(2, "Your name").max(80) }), req.body);
  if (l.paid_at) throw new HttpError(409, "This job is already paid.", "conflict");
  if (l.revoked_at || new Date(l.expires_at) < new Date()) throw new HttpError(410, "This link has expired. Ask the driver to send a new one.", "link_expired");
  await assertPaymentsOpen();
  const r = await one("SELECT customer_id FROM requests WHERE id=$1", [l.request_id]);
  const out = await tx(async (c) => {
    // Claim the link first so two dispatchers can't pay the same link twice.
    const claim = await c.query("UPDATE pay_links SET paid_at=now() WHERE id=$1 AND paid_at IS NULL AND revoked_at IS NULL RETURNING id", [l.id]);
    if (!claim.rowCount) throw new HttpError(409, "This job is already paid.", "conflict");
    return recordPayment(c, { requestId: l.request_id, quoteId: l.quote_id, customerId: r.customer_id, payer: "dispatcher", payerName: b.payerName, actorId: null, body: b });
  });
  await afterPayment(null, l.request_id, out);
  res.json({ ok: true, pending: out.pending });
}));

payLinkRouter.get("/:token/receipt.csv", h(async (req, res) => {
  const l = await linkFor(req.params.token as string);
  if (!l.paid_at || new Date(l.paid_at).getTime() < Date.now() - 30 * 86400_000) throw notFound("No receipt for this link.");
  const r = await one("SELECT customer_id FROM requests WHERE id=$1", [l.request_id]);
  const rc = await receiptFor(l.request_id, r.customer_id);
  if (!rc) throw notFound("No receipt for this link.");
  sendCsv(res, `${rc.receipt_no}.csv`, [rc]);
}));
