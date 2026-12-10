import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { one, q, tx } from "../db.ts";
import { conflict, h, HttpError, notFound, parse } from "../lib/http.ts";
import { audit, requireKind, sha256 } from "../lib/auth.ts";
import { payQuote } from "../lib/payQuote.ts";
import { SERVICES } from "../../shared/constants.ts";

/**
 * Batch 1 (approved 2026-12-10): dispatcher pay-link. The driver on the roadside sends the provider's quote to whoever pays
 * (dispatcher, fleet office, owner). The payer opens a link, sees a masked summary, and pays in the app. No account needed.
 * Only a hash of the token is stored; a link lasts 48 hours, one active link per job, and it dies when the quote is replaced.
 */
export const PAY_LINK_HOURS = 48;
const serviceLabel = (id: string) => SERVICES.find((s) => s.id === id)?.label ?? id;

/* ----- Customer side: create a link ----- */
export const payLinkCustomerRouter = Router();
payLinkCustomerRouter.use(requireKind("customer"));

payLinkCustomerRouter.get("/pay-link-contact", h(async (req, res) => {
  const u = await one("SELECT dispatcher_name, dispatcher_contact FROM users WHERE id=$1", [req.user!.id]);
  res.json({ name: u?.dispatcher_name ?? "", contact: u?.dispatcher_contact ?? "" });
}));

payLinkCustomerRouter.post("/requests/:id/quotes/:qid/pay-link", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const qid = parse(z.coerce.number().int().positive(), req.params.qid);
  const b = parse(z.object({
    payerName: z.string().trim().min(2, "Who pays? Add a name").max(80),
    payerContact: z.string().trim().max(120).default(""),
    remember: z.boolean().default(true),
  }), req.body);
  const token = crypto.randomBytes(32).toString("base64url");
  const link = await tx(async (c) => {
    const r = await c.query(`SELECT qt.id FROM requests r JOIN quotes qt ON qt.request_id=r.id
        WHERE r.id=$1 AND r.customer_id=$2 AND qt.id=$3 AND qt.status='sent' AND r.status IN ('accepted','on_the_way','in_progress') FOR UPDATE OF r`, [id, req.user!.id, qid]);
    if (!r.rowCount) throw notFound("There's no open quote to send.");
    // One active link per job: a new link replaces the old one.
    await c.query("UPDATE pay_links SET status='revoked' WHERE request_id=$1 AND status='active'", [id]);
    const ins = await c.query(`INSERT INTO pay_links(token_hash,request_id,quote_id,created_by,payer_name,payer_contact,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(hours => $7)) RETURNING id, expires_at`,
      [sha256(token), id, qid, req.user!.id, b.payerName, b.payerContact, PAY_LINK_HOURS]);
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'pay_link',$2,$3)", [id, req.user!.id, `Quote sent to ${b.payerName} to pay`]);
    if (b.remember) await c.query("UPDATE users SET dispatcher_name=$1, dispatcher_contact=$2 WHERE id=$3", [b.payerName, b.payerContact, req.user!.id]);
    return ins.rows[0];
  });
  await audit(req.user!.id, "pay_link.create", `request:${id}`, { quoteId: qid, linkId: link.id });
  res.status(201).json({ url: `/pay/${token}`, expiresAt: link.expires_at });
}));

/* ----- Public side: view and pay (no account) ----- */
export const payLinkPublicRouter = Router();
const payLimiter = rateLimit({ windowMs: 15 * 60_000, limit: Number(process.env.PAY_LINK_RATE_LIMIT ?? 60), standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many tries. Please wait a few minutes.", code: "rate_limited" } });
const tokenParam = z.string().regex(/^[A-Za-z0-9_-]{40,60}$/, "This link isn't valid.");

async function loadLink(token: string) {
  const l = await one(`SELECT pl.*, (pl.expires_at < now()) AS expired, qt.status AS quote_status FROM pay_links pl JOIN quotes qt ON qt.id=pl.quote_id
      WHERE pl.token_hash=$1`, [sha256(token)]);
  if (!l) throw notFound("This pay link isn't valid. Ask the driver to send a new one.");
  return l;
}
function linkState(l: any): "open" | "paid" | "expired" | "replaced" | "revoked" {
  if (l.status === "paid") return "paid";
  if (l.status === "revoked") return l.quote_status === "paid" ? "paid" : "revoked";
  if (l.quote_status !== "sent") return l.quote_status === "paid" ? "paid" : "replaced";
  if (l.expired) return "expired";
  return "open";
}

payLinkPublicRouter.get("/pay/:token", payLimiter, h(async (req, res) => {
  const l = await loadLink(parse(tokenParam, req.params.token));
  if (!l.opened_at) await q("UPDATE pay_links SET opened_at=now() WHERE id=$1", [l.id]);
  // Masked: company or first name only. Never the location, address or phone numbers.
  const d = await one(`SELECT r.service, r.truck_type, r.truck_details, r.unit_number, r.status AS job_status,
        COALESCE(NULLIF(u.company,''), split_part(u.name,' ',1)) AS customer,
        p.name AS provider_name, p.city AS provider_city, p.state AS provider_state, (p.docs_status='approved') AS provider_verified,
        qt.quote_cents, qt.markup_percent, qt.markup_cents, qt.fee_cents, qt.discount_cents, qt.discounts, qt.total_cents, qt.note, qt.created_at AS quoted_at
      FROM requests r JOIN users u ON u.id=r.customer_id JOIN quotes qt ON qt.id=$2 JOIN providers p ON p.id=qt.provider_id WHERE r.id=$1`, [l.request_id, l.quote_id]);
  res.json({ state: linkState(l), payerName: l.payer_name, expiresAt: l.expires_at, ...d, service_label: serviceLabel(d.service) });
}));

payLinkPublicRouter.post("/pay/:token/pay", payLimiter, h(async (req, res) => {
  const l = await loadLink(parse(tokenParam, req.params.token));
  const b = parse(z.object({ expectedTotalCents: z.number().int().min(0), payerName: z.string().trim().min(2, "Add your name").max(80) }), req.body);
  const state = linkState(l);
  if (state === "paid") throw conflict("This job is already paid.");
  if (state === "expired") throw new HttpError(410, "This pay link expired. Ask the driver to send a new one.", "link_expired");
  if (state === "replaced" || state === "revoked") throw new HttpError(410, "The provider changed the quote, so this link no longer works. Ask the driver for a new link.", "link_replaced");
  await payQuote({ requestId: l.request_id, quoteId: l.quote_id, customerId: l.created_by, actorId: null, expectedTotalCents: b.expectedTotalCents,
    payLinkId: l.id, payerName: b.payerName });
  res.json({ ok: true });
}));
