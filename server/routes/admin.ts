import { Router } from "express";
import { z } from "zod";
import { config } from "../config.ts";
import { one, q, tx } from "../db.ts";
import { bad, conflict, forbidden, h, notFound, parse } from "../lib/http.ts";
import { audit, normalizePhone, requireAdminRole, requireKind } from "../lib/auth.ts";
import { milesSql } from "../lib/geo.ts";
import { notifyTaken } from "../lib/dispatch.ts";
import { toProvider, toUser } from "../lib/realtime.ts";
import { priceQuote } from "../lib/pricing.ts";
import { getSettings, setSetting, RISK_WEIGHTS } from "../lib/settings.ts";
import { BAND_LABEL, providerRisk, requestRisk, RISK_LABEL, userRisk } from "../lib/risk.ts";
import { RECHECK_DAYS, SERVICE_IDS, requiredPolicies } from "../../shared/constants.ts";
import { bootWith, runScenario, SCENARIOS, type ScenarioId } from "../lib/lab.ts";

export const adminRouter = Router();
adminRouter.use(requireKind("admin"));
const idParam = (v: unknown) => parse(z.coerce.number().int().positive(), v);

adminRouter.get("/overview", h(async (_req, res) => {
  const k = await one(`SELECT
      (SELECT count(*) FROM requests WHERE created_at > now() - interval '24 hours')::int AS requests_today,
      (SELECT count(*) FROM requests WHERE status='open')::int AS open_now,
      (SELECT round(100.0 * count(*) FILTER (WHERE accepted_at IS NOT NULL) / NULLIF(count(*) FILTER (WHERE status <> 'open'),0))
         FROM requests WHERE created_at > now() - interval '30 days')::int AS accept_rate,
      (SELECT round(avg(extract(epoch FROM accepted_at - created_at)/60)) FROM requests WHERE accepted_at > now() - interval '30 days')::int AS avg_accept_minutes,
      (SELECT count(*) FROM providers WHERE status='pending')::int AS pending_providers,
      (SELECT count(*) FROM reports WHERE status='open')::int AS open_reports,
      (SELECT COALESCE(sum(pl.price_cents),0) FROM providers p JOIN plans pl ON pl.tier=p.tier WHERE p.status='approved' AND p.subscription='active')::int AS mrr_cents,
      (SELECT count(*) FROM providers WHERE status='approved' AND subscription='trial')::int AS on_trial,
      (SELECT COALESCE(sum(platform_cents),0) FROM payments WHERE status='paid' AND created_at > now() - interval '30 days')::int AS platform_30d_cents,
      ((SELECT count(*) FROM assets WHERE status='pending') + (SELECT count(*) FROM providers WHERE docs_status='pending'))::int AS to_verify,
      ((SELECT count(*) FROM messages WHERE flag <> '' AND created_at > now() - interval '7 days')
        + (SELECT count(*) FROM requests WHERE (location_flag LIKE 'mismatch%' OR customer_match = false) AND created_at > now() - interval '7 days'))::int AS flags_7d,
      (SELECT count(*) FROM risk_flags WHERE status='open')::int AS risk_open,
      (SELECT count(*) FROM payments WHERE payout_hold)::int AS payouts_held`);
  const tiers = await q(`SELECT pl.tier, pl.name, count(p.id)::int AS n FROM plans pl LEFT JOIN providers p ON p.tier=pl.tier AND p.status='approved' GROUP BY pl.tier, pl.name, pl.sort ORDER BY pl.sort`);
  const byService = await q(`SELECT service, count(*)::int n FROM requests WHERE created_at > now() - interval '30 days' GROUP BY service ORDER BY n DESC`);
  res.json({ ...k, tiers, byService });
}));

adminRouter.get("/providers", h(async (req, res) => {
  const f = parse(z.object({ status: z.enum(["pending", "approved", "rejected", "suspended", "all"]).default("all"), q: z.string().max(80).default("") }), req.query);
  res.json(await q(`SELECT p.id, p.name, p.business_type, p.city, p.state, p.status, p.tier, p.subscription, p.trial_ends_at, p.categories, p.jobs_completed,
        p.license_file, p.insurance_file, p.created_at, p.accepts_customer_discounts, p.docs_status,
        (SELECT count(*) FROM assets a WHERE a.provider_id=p.id AND a.status='approved')::int AS verified_assets,
        (SELECT count(*) FROM discounts d WHERE d.provider_id=p.id AND d.active)::int AS discounts,
        (SELECT email FROM users WHERE provider_id=p.id AND provider_role='owner' LIMIT 1) AS owner_email,
        COALESCE((SELECT avg((speed+price+quality+communication)/4.0) FROM reviews WHERE provider_id=p.id AND NOT hidden),0)::float AS rating
      FROM providers p WHERE ($1='all' OR p.status=$1) AND ($2='' OR p.name ILIKE '%'||$2||'%' OR p.city ILIKE '%'||$2||'%')
      ORDER BY (p.status='pending') DESC, p.created_at DESC LIMIT 300`, [f.status, f.q]));
}));

adminRouter.post("/providers/:id/status", requireAdminRole("operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ status: z.enum(["approved", "rejected", "suspended"]), note: z.string().trim().max(500).default("") }), req.body);
  const p = await one("UPDATE providers SET status=$1 WHERE id=$2 RETURNING id", [b.status, id]);
  if (!p) throw notFound();
  await audit(req.user!.id, `provider.${b.status}`, `provider:${id}`, { note: b.note });
  toProvider(id, "business", {});
  res.json({ ok: true });
}));

adminRouter.post("/providers/:id/tier", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ tier: z.enum(["basic", "pro", "premium"]), subscription: z.enum(["trial", "active", "past_due", "cancelled"]) }), req.body);
  const p = await one("UPDATE providers SET tier=$1, subscription=$2 WHERE id=$3 RETURNING id", [b.tier, b.subscription, id]);
  if (!p) throw notFound();
  await audit(req.user!.id, "provider.tier", `provider:${id}`, b);
  toProvider(id, "business", {});
  res.json({ ok: true });
}));

adminRouter.get("/requests", h(async (req, res) => {
  const f = parse(z.object({ status: z.string().max(20).default("all") }), req.query);
  res.json(await q(`SELECT r.id, r.mode, r.service, r.truck_type, r.urgency, r.status, r.created_at, r.expires_at, r.address, r.lat, r.lng,
        u.name AS customer_name, p.name AS provider_name,
        (SELECT count(*) FROM request_offers o WHERE o.request_id=r.id)::int AS offers
      FROM requests r JOIN users u ON u.id=r.customer_id LEFT JOIN providers p ON p.id=r.accepted_provider_id
     WHERE ($1='all' OR r.status=$1) ORDER BY (r.status='open') DESC, r.created_at DESC LIMIT 300`, [f.status]));
}));

adminRouter.get("/requests/:id", h(async (req, res) => {
  const id = idParam(req.params.id);
  const r = await one(`SELECT r.*, u.name AS customer_name, u.phone AS customer_phone, p.name AS provider_name FROM requests r
      JOIN users u ON u.id=r.customer_id LEFT JOIN providers p ON p.id=r.accepted_provider_id WHERE r.id=$1`, [id]);
  if (!r) throw notFound();
  const events = await q("SELECT status, note, created_at FROM request_events WHERE request_id=$1 ORDER BY created_at", [id]);
  const quotes = await q("SELECT * FROM quotes WHERE request_id=$1 ORDER BY created_at DESC", [id]);
  const payment = await one("SELECT * FROM payments WHERE request_id=$1", [id]);
  const offers = await q("SELECT o.*, p.name, p.tier FROM request_offers o JOIN providers p ON p.id=o.provider_id WHERE o.request_id=$1 ORDER BY o.notify_at", [id]);
  const dist = milesSql("$1", "$2", "p.");
  const nearby = await q(`SELECT p.id, p.name, p.tier, ${dist}::float AS distance FROM providers p
      WHERE p.status='approved' AND $3 = ANY(p.categories) ORDER BY distance LIMIT 10`, [r.lat, r.lng, r.service]);
  const messages = await q(`SELECT m.id, m.body, m.photo_id, m.flag, m.read_at, m.created_at, u.name AS sender_name, u.kind AS sender_kind FROM messages m JOIN users u ON u.id=m.sender_id
      WHERE m.request_id=$1 ORDER BY m.created_at`, [id]);
  const risk = (await requestRisk([id])).get(id);
  res.json({ ...r, events, offers, nearby, quotes, payment, messages, risk });
}));

/** Admin steps in and gives an open request to a specific provider. */
adminRouter.post("/requests/:id/assign", requireAdminRole("operations", "support"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const { providerId } = parse(z.object({ providerId: z.number().int().positive() }), req.body);
  const prov = await one("SELECT id FROM providers WHERE id=$1 AND status='approved'", [providerId]);
  if (!prov) throw bad("That provider isn't approved.");
  const r = await tx(async (c) => {
    const won = await c.query(`UPDATE requests SET status='accepted', accepted_provider_id=$2, accepted_at=now() WHERE id=$1 AND status IN ('open','expired') RETURNING customer_id`, [id, providerId]);
    if (!won.rowCount) throw conflict("This request is no longer open.");
    await c.query(`INSERT INTO request_offers(request_id,provider_id,notify_at,distance_miles,status) VALUES ($1,$2,now(),0,'won')
                   ON CONFLICT (request_id,provider_id) DO UPDATE SET status='won'`, [id, providerId]);
    await c.query("UPDATE request_offers SET status='taken' WHERE request_id=$1 AND provider_id<>$2 AND status='pending'", [id, providerId]);
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'accepted',$2,'Assigned by HeyBigTruck admin')", [id, req.user!.id]);
    return won.rows[0];
  });
  await audit(req.user!.id, "request.assign", `request:${id}`, { providerId });
  toUser(r.customer_id, "request", { requestId: id });
  toProvider(providerId, "request", { requestId: id });
  await notifyTaken(id, providerId);
  res.json({ ok: true });
}));

adminRouter.get("/customers", h(async (req, res) => {
  const f = parse(z.object({ q: z.string().max(80).default("") }), req.query);
  res.json(await q(`SELECT u.id, u.name, u.phone, u.company, u.blocked, u.created_at,
        (SELECT count(*) FROM requests WHERE customer_id=u.id)::int AS requests,
        (SELECT count(*) FROM reports rp JOIN requests r ON r.id=rp.request_id WHERE r.customer_id=u.id)::int AS reports
      FROM users u WHERE u.kind='customer' AND ($1='' OR u.name ILIKE '%'||$1||'%' OR u.phone LIKE '%'||$1||'%')
      ORDER BY u.created_at DESC LIMIT 300`, [f.q]));
}));

adminRouter.post("/customers/:id/block", requireAdminRole("operations", "support"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ blocked: z.boolean(), reason: z.string().trim().max(300).default("") }), req.body);
  const u = await one("UPDATE users SET blocked=$1 WHERE id=$2 AND kind='customer' RETURNING phone", [b.blocked, id]);
  if (!u) throw notFound();
  if (b.blocked) {
    await q("INSERT INTO blocked_phones(phone,reason,blocked_by) VALUES ($1,$2,$3) ON CONFLICT (phone) DO UPDATE SET reason=$2", [u.phone, b.reason || "Blocked by admin", req.user!.id]);
    await q("DELETE FROM sessions WHERE user_id=$1", [id]);
    await q("UPDATE requests SET status='cancelled' WHERE customer_id=$1 AND status='open'", [id]);
  } else {
    await q("DELETE FROM blocked_phones WHERE phone=$1", [u.phone]);
  }
  await audit(req.user!.id, b.blocked ? "customer.block" : "customer.unblock", `user:${id}`, { reason: b.reason });
  res.json({ ok: true });
}));

adminRouter.post("/blocked-phones", requireAdminRole("operations", "support"), h(async (req, res) => {
  const b = parse(z.object({ phone: z.string().max(30), reason: z.string().trim().min(2).max(300) }), req.body);
  const phone = normalizePhone(b.phone);
  await q("INSERT INTO blocked_phones(phone,reason,blocked_by) VALUES ($1,$2,$3) ON CONFLICT (phone) DO UPDATE SET reason=$2", [phone, b.reason, req.user!.id]);
  await audit(req.user!.id, "phone.block", phone, { reason: b.reason });
  res.json({ ok: true });
}));

adminRouter.get("/reports", h(async (_req, res) => {
  res.json(await q(`SELECT rp.*, p.name AS provider_name, u.name AS customer_name, u.id AS customer_id, u.phone AS customer_phone, u.blocked AS customer_blocked, r.service
      FROM reports rp JOIN providers p ON p.id=rp.provider_id JOIN requests r ON r.id=rp.request_id JOIN users u ON u.id=r.customer_id
      ORDER BY (rp.status='open') DESC, rp.created_at DESC LIMIT 300`));
}));

adminRouter.post("/reports/:id", requireAdminRole("operations", "support"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ status: z.enum(["upheld", "dismissed"]), note: z.string().trim().max(500).default("") }), req.body);
  const r = await one("UPDATE reports SET status=$1, admin_note=$2 WHERE id=$3 RETURNING id", [b.status, b.note, id]);
  if (!r) throw notFound();
  await audit(req.user!.id, `report.${b.status}`, `report:${id}`, { note: b.note });
  res.json({ ok: true });
}));

adminRouter.get("/reviews", h(async (_req, res) => {
  res.json(await q(`SELECT rv.*, p.name AS provider_name, u.name AS customer_name FROM reviews rv JOIN providers p ON p.id=rv.provider_id JOIN users u ON u.id=rv.customer_id
      ORDER BY rv.created_at DESC LIMIT 300`));
}));

adminRouter.post("/reviews/:id/hide", requireAdminRole("support", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const { hidden, reason } = parse(z.object({ hidden: z.boolean(), reason: z.string().trim().max(300).default("") }), req.body);
  // S12: hiding a review needs a reason on record (e.g. evidence of extortion), so it can't be used to bury honest reviews.
  if (hidden && reason.length < 5) throw bad("Write why this review is hidden (for example: the customer asked for money to remove it).");
  const r = await one("UPDATE reviews SET hidden=$1, hide_reason=$3 WHERE id=$2 RETURNING provider_id", [hidden, id, hidden ? reason : ""]);
  if (!r) throw notFound();
  await audit(req.user!.id, hidden ? "review.hide" : "review.show", `review:${id}`, { reason });
  res.json({ ok: true });
}));

adminRouter.get("/plans", h(async (_req, res) => res.json(await q("SELECT * FROM plans ORDER BY sort"))));

adminRouter.put("/plans/:tier", requireAdminRole("finance"), h(async (req, res) => {
  const tier = parse(z.enum(["basic", "pro", "premium"]), req.params.tier);
  const b = parse(z.object({
    name: z.string().trim().min(2).max(30), priceCents: z.number().int().min(0).max(10_000_00),
    radiusMiles: z.number().int().min(5).max(500), maxCategories: z.number().int().min(1).max(99),
    alertDelayUrgentSec: z.number().int().min(0).max(600), alertDelayPlannedSec: z.number().int().min(0).max(86400), badge: z.boolean(),
  }), req.body);
  await q(`UPDATE plans SET name=$1, price_cents=$2, radius_miles=$3, max_categories=$4, alert_delay_urgent_sec=$5, alert_delay_planned_sec=$6, badge=$7 WHERE tier=$8`,
    [b.name, b.priceCents, b.radiusMiles, b.maxCategories, b.alertDelayUrgentSec, b.alertDelayPlannedSec, b.badge, tier]);
  await audit(req.user!.id, "plan.update", `plan:${tier}`, b);
  res.json({ ok: true });
}));

/* ----- V20 Discounts: set by admin, shown to customers, paid by providers ----- */
const SERVICES_ENUM = z.enum(SERVICE_IDS);
const discountBody = z.object({
  scope: z.enum(["provider", "customer"]),
  providerId: z.number().int().positive().optional(),
  customerId: z.number().int().positive().optional(),
  kind: z.enum(["percent", "amount"]),
  percent: z.number().gt(0).max(90).optional(),
  amountCents: z.number().int().min(1).max(1_000_000).optional(),
  services: z.array(SERVICES_ENUM).max(SERVICE_IDS.length).default([]),
  label: z.string().trim().max(60).default(""),
  note: z.string().trim().max(500).default(""),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
}).superRefine((b, ctx) => {
  if (b.scope === "provider" && !b.providerId) ctx.addIssue({ code: "custom", message: "Pick a provider", path: ["providerId"] });
  if (b.scope === "customer" && !b.customerId) ctx.addIssue({ code: "custom", message: "Pick a customer", path: ["customerId"] });
  if (b.kind === "percent" && !b.percent) ctx.addIssue({ code: "custom", message: "Enter a percent", path: ["percent"] });
  if (b.kind === "amount" && !b.amountCents) ctx.addIssue({ code: "custom", message: "Enter an amount", path: ["amountCents"] });
  if (b.startsAt && b.endsAt && new Date(b.endsAt) <= new Date(b.startsAt)) ctx.addIssue({ code: "custom", message: "End date must be after the start", path: ["endsAt"] });
});

adminRouter.get("/discounts", h(async (_req, res) => {
  res.json(await q(`SELECT d.*, p.name AS provider_name, u.name AS customer_name, u.company AS customer_company, cb.name AS created_by_name,
        (d.active AND (d.starts_at IS NULL OR d.starts_at <= now()) AND (d.ends_at IS NULL OR d.ends_at > now())) AS live
      FROM discounts d LEFT JOIN providers p ON p.id=d.provider_id LEFT JOIN users u ON u.id=d.customer_id LEFT JOIN users cb ON cb.id=d.created_by
      ORDER BY d.active DESC, d.created_at DESC LIMIT 500`));
}));

adminRouter.post("/discounts", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const b = parse(discountBody, req.body);
  if (b.scope === "provider" && !(await one("SELECT 1 FROM providers WHERE id=$1", [b.providerId]))) throw bad("Provider not found.");
  if (b.scope === "customer" && !(await one("SELECT 1 FROM users WHERE id=$1 AND kind='customer'", [b.customerId]))) throw bad("Customer not found.");
  const d = await one(`INSERT INTO discounts(scope,provider_id,customer_id,kind,percent,amount_cents,services,label,note,starts_at,ends_at,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [b.scope, b.scope === "provider" ? b.providerId : null, b.scope === "customer" ? b.customerId : null, b.kind,
     b.kind === "percent" ? b.percent : null, b.kind === "amount" ? b.amountCents : null, b.services, b.label, b.note, b.startsAt ?? null, b.endsAt ?? null, req.user!.id]);
  await audit(req.user!.id, "discount.create", `discount:${d.id}`, b);
  if (b.scope === "provider") toProvider(b.providerId!, "business", {});
  res.status(201).json({ id: d.id });
}));

adminRouter.post("/discounts/:id/active", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  const d = await one("UPDATE discounts SET active=$1 WHERE id=$2 RETURNING provider_id", [active, id]);
  if (!d) throw notFound();
  await audit(req.user!.id, active ? "discount.resume" : "discount.pause", `discount:${id}`);
  if (d.provider_id) toProvider(d.provider_id, "business", {});
  res.json({ ok: true });
}));

/** Remove: quotes already sent keep their frozen price; only new quotes are affected. */
adminRouter.delete("/discounts/:id", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const d = await one("DELETE FROM discounts WHERE id=$1 RETURNING provider_id, scope, kind, percent, amount_cents", [id]);
  if (!d) throw notFound();
  await audit(req.user!.id, "discount.remove", `discount:${id}`, d);
  if (d.provider_id) toProvider(d.provider_id, "business", {});
  res.json({ ok: true });
}));

/** Tick box per provider: honor customer-side discounts. */
adminRouter.post("/providers/:id/customer-discounts", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
  const p = await one("UPDATE providers SET accepts_customer_discounts=$1 WHERE id=$2 RETURNING id", [enabled, id]);
  if (!p) throw notFound();
  await audit(req.user!.id, enabled ? "provider.customer_discounts_on" : "provider.customer_discounts_off", `provider:${id}`);
  toProvider(id, "business", {});
  res.json({ ok: true });
}));

/* ----- LP15/LP16 HeyBigTruck commission: % of each completed job, taken from the provider payout (finance). Table keeps its old name. ----- */
adminRouter.get("/markup", h(async (_req, res) => {
  res.json(await q(`SELECT m.*, p.name AS provider_name, cb.name AS created_by_name FROM markup_rules m LEFT JOIN providers p ON p.id=m.provider_id
      LEFT JOIN users cb ON cb.id=m.created_by ORDER BY m.active DESC, CASE m.scope WHEN 'global' THEN 1 WHEN 'service' THEN 2 ELSE 3 END, m.created_at DESC`));
}));

const markupBody = z.object({
  scope: z.enum(["global", "service", "provider"]),
  service: SERVICES_ENUM.optional(), providerId: z.number().int().positive().optional(),
  percent: z.number().min(0).max(50),
  /** No flat customer fee any more (LP15). Older clients may still send it; it is ignored. */
  feeCents: z.number().int().min(0).max(100000).optional(),
  note: z.string().trim().max(500).default(""),
}).superRefine((b, ctx) => {
  if (b.scope === "service" && !b.service) ctx.addIssue({ code: "custom", message: "Pick a service", path: ["service"] });
  if (b.scope === "provider" && !b.providerId) ctx.addIssue({ code: "custom", message: "Pick a provider", path: ["providerId"] });
});

/** Saving a rule replaces the active rule for the same target (old one is kept, paused, for history). */
adminRouter.post("/markup", requireAdminRole("finance"), h(async (req, res) => {
  const b = parse(markupBody, req.body);
  if (b.scope === "provider" && !(await one("SELECT 1 FROM providers WHERE id=$1", [b.providerId]))) throw bad("Provider not found.");
  const id = await tx(async (c) => {
    await c.query(`UPDATE markup_rules SET active=false WHERE active AND scope=$1 AND
        (($1='global') OR ($1='service' AND service=$2) OR ($1='provider' AND provider_id=$3))`, [b.scope, b.service ?? null, b.providerId ?? null]);
    const r = await c.query(`INSERT INTO markup_rules(scope,service,provider_id,percent,fee_cents,note,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [b.scope, b.scope === "service" ? b.service : null, b.scope === "provider" ? b.providerId : null, b.percent, 0, b.note, req.user!.id]);
    return r.rows[0].id;
  });
  await audit(req.user!.id, "markup.set", `markup:${id}`, b);
  res.status(201).json({ id });
}));

adminRouter.delete("/markup/:id", requireAdminRole("finance"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const r = await one("UPDATE markup_rules SET active=false WHERE id=$1 AND active RETURNING scope", [id]);
  if (!r) throw notFound();
  await audit(req.user!.id, "markup.remove", `markup:${id}`);
  res.json({ ok: true });
}));

/** Price preview for admin: what a quote would cost for a provider and service. */
adminRouter.post("/markup/preview", h(async (req, res) => {
  const b = parse(z.object({ providerId: z.number().int().positive(), service: SERVICES_ENUM, customerId: z.number().int().positive().nullable().default(null), amountCents: z.number().int().min(100).max(10_000_000) }), req.body);
  res.json(await priceQuote(b.providerId, b.customerId ?? 0, b.service, b.amountCents));
}));

/* ----- Payments (simulated in demo) ----- */
adminRouter.get("/payments", h(async (req, res) => {
  // Full fleet money codes are shown only to Owner and Finance, and only until checked.
  const seeCodes = ["owner", "finance"].includes(req.user!.admin_role ?? "");
  const rows = await q(`SELECT pm.*, ${seeCodes ? "pm.money_code_secret" : "NULL"} AS money_code, p.name AS provider_name, u.name AS customer_name, r.service, r.vin, r.unit_number FROM payments pm
      JOIN providers p ON p.id=pm.provider_id JOIN users u ON u.id=pm.customer_id JOIN requests r ON r.id=pm.request_id
      ORDER BY pm.created_at DESC LIMIT 300`);
  const totals = await one(`SELECT COALESCE(sum(total_cents),0)::int AS gross, COALESCE(sum(platform_cents),0)::int AS platform,
      COALESCE(sum(provider_payout_cents),0)::int AS payouts, COALESCE(sum(discount_cents),0)::int AS discounts, count(*)::int AS n
      FROM payments WHERE status='paid' AND created_at > now() - interval '30 days'`);
  res.json({ rows: rows.map(({ money_code_secret: _s, ...r }) => r), totals, can_see_codes: seeCodes });
}));

/* ----- L4: privacy requests (delete / copy of data). Customers' own deletions are logged here as done. ----- */
adminRouter.get("/data-requests", h(async (_req, res) => {
  res.json(await q(`SELECT d.*, u.kind AS user_kind, u.email, u.phone, b.name AS done_by_name FROM data_requests d LEFT JOIN users u ON u.id=d.user_id
      LEFT JOIN users b ON b.id=d.done_by ORDER BY (d.status='pending') DESC, d.created_at DESC LIMIT 200`));
}));
adminRouter.post("/data-requests/:id/decision", requireAdminRole("operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ status: z.enum(["done", "refused"]), note: z.string().trim().max(500).default("") }), req.body);
  if (b.status === "refused" && b.note.length < 3) throw bad("Write the reason (it is sent to the person).");
  const r = await one("UPDATE data_requests SET status=$2, note=CASE WHEN $3='' THEN note ELSE $3 END, done_at=now(), done_by=$4 WHERE id=$1 AND status='pending' RETURNING id",
    [id, b.status, b.note, req.user!.id]);
  if (!r) throw conflict("This request isn't pending.");
  await audit(req.user!.id, `privacy.request_${b.status}`, `data_request:${id}`, { note: b.note });
  res.json({ ok: true });
}));

/* ----- F1 feature switches ----- */
adminRouter.get("/settings", h(async (_req, res) => {
  const rows = await q(`SELECT s.key, s.updated_at, u.name AS updated_by_name FROM app_settings s LEFT JOIN users u ON u.id=s.updated_by`);
  res.json({ values: await getSettings(), meta: rows });
}));

const MONEY_SWITCHES = ["payments_enabled", "discounts_enabled", "markup_enabled", "trip_fee_enabled", "trip_fee_cents", "payout_hold_max_hours", "subscriptions_enabled"] as const;
adminRouter.put("/settings", h(async (req, res) => {
  const b = parse(z.object({
    payments_enabled: z.boolean().optional(), discounts_enabled: z.boolean().optional(), markup_enabled: z.boolean().optional(),
    location_mismatch_miles: z.number().int().min(1).max(500).optional(), new_account_max_active: z.number().int().min(1).max(5).optional(),
    gps_max_mph: z.number().int().min(60).max(300).optional(), arrival_max_miles: z.number().min(0.1).max(10).optional(),
    late_cancel_limit: z.number().int().min(1).max(20).optional(), trip_fee_enabled: z.boolean().optional(), trip_fee_cents: z.number().int().min(0).max(50000).optional(),
    price_jump_percent: z.number().int().min(5).max(200).optional(), risk_mode: z.enum(["shadow", "enforce"]).optional(),
    payout_hold_max_hours: z.number().int().min(1).max(168).optional(), request_help_enabled: z.boolean().optional(),
    subscriptions_enabled: z.boolean().optional(), extra_services_enabled: z.boolean().optional(), sms_alerts_enabled: z.boolean().optional(),
    risk_weights: z.record(z.enum(Object.keys(RISK_WEIGHTS) as [string, ...string[]]), z.number().int().min(0).max(100)).optional(),
  }).strict(), req.body);
  const role = req.user!.admin_role;
  for (const [k, v] of Object.entries(b)) {
    const money = (MONEY_SWITCHES as readonly string[]).includes(k);
    const allowed = role === "owner" || (money ? role === "finance" : role === "operations");
    if (!allowed) throw forbidden(money ? "Only Owner or Finance can change payment, discount and fee switches." : "Only Owner or Operations can change safety limits.");
    if (k === "risk_mode" && role !== "owner") throw forbidden("Only the Owner can turn risk enforcement on or off.");
    await setSetting(k as any, k === "risk_weights" ? { ...(await getSettings()).risk_weights, ...(v as object) } : v, req.user!.id);
    await audit(req.user!.id, "setting.change", k, { value: v });
  }
  res.json({ ok: true, values: await getSettings() });
}));

/* ----- S10 risk queue: every open signal, the riskiest jobs/providers/customers, and held payouts ----- */
adminRouter.get("/risk", h(async (_req, res) => {
  const s = await getSettings();
  const flags = await q(`SELECT f.*, p.name AS provider_name, u.name AS user_name, u.kind AS user_kind, r.service, d.name AS decided_by_name
      FROM risk_flags f LEFT JOIN providers p ON p.id=f.provider_id LEFT JOIN users u ON u.id=f.user_id LEFT JOIN requests r ON r.id=f.request_id
      LEFT JOIN users d ON d.id=f.decided_by ORDER BY (f.status='open') DESC, f.created_at DESC LIMIT 300`);
  const ids = (col: string) => [...new Set(flags.filter((f) => f.status === "open" && f[col]).map((f) => f[col] as number))];
  const [rq, pv, us] = await Promise.all([requestRisk(ids("request_id")), providerRisk(ids("provider_id")), userRisk(ids("user_id"))]);
  const names = new Map<string, string>();
  for (const f of flags) { if (f.provider_id) names.set("p" + f.provider_id, f.provider_name); if (f.user_id) names.set("u" + f.user_id, f.user_name); if (f.request_id) names.set("r" + f.request_id, f.service); }
  const top = (m: Map<number, any>, kind: string, pre: string) => [...m.entries()].map(([id, r]) => ({ kind, id, name: names.get(pre + id) ?? "", ...r }));
  const subjects = [...top(rq, "request", "r"), ...top(pv, "provider", "p"), ...top(us, "customer", "u")].sort((a, b) => b.score - a.score).slice(0, 30);
  const held = await q(`SELECT pm.id, pm.request_id, pm.total_cents, pm.provider_payout_cents, pm.hold_reason, pm.created_at, p.name AS provider_name,
        pm.created_at + make_interval(hours => $1::int) AS decide_by FROM payments pm JOIN providers p ON p.id=pm.provider_id WHERE pm.payout_hold ORDER BY pm.created_at`, [s.payout_hold_max_hours]);
  res.json({ mode: s.risk_mode, weights: s.risk_weights, labels: RISK_LABEL, bands: BAND_LABEL, flags, subjects, held, hold_hours: s.payout_hold_max_hours });
}));

adminRouter.post("/risk/:id", requireAdminRole("operations", "support"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ status: z.enum(["cleared", "upheld"]), note: z.string().trim().max(500).default("") }), req.body);
  // Clearing removes the points (false alarm). Upholding keeps them on record and closes the item.
  const r = await one("UPDATE risk_flags SET status=$2, admin_note=$3, decided_by=$4, decided_at=now() WHERE id=$1 AND status='open' RETURNING id, kind", [id, b.status, b.note, req.user!.id]);
  if (!r) throw notFound("Flag not found or already decided.");
  await audit(req.user!.id, "risk." + b.status, "risk:" + id, { kind: r.kind, note: b.note });
  res.json({ ok: true });
}));

adminRouter.post("/payments/:id/release", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const r = await one("UPDATE payments SET payout_hold=false, hold_reason=hold_reason || ' (released by staff)' WHERE id=$1 AND payout_hold RETURNING provider_id", [id]);
  if (!r) throw notFound("No held payout.");
  await audit(req.user!.id, "payout.release", "payment:" + id);
  toProvider(r.provider_id, "business", {});
  res.json({ ok: true });
}));

/* ----- F5 verification queue: documents, trucks/equipment, and "didn't match" reports ----- */
adminRouter.get("/verification", h(async (_req, res) => {
  const assets = await q(`SELECT a.*, p.name AS provider_name, p.city, p.state,
      COALESCE((SELECT json_agg(json_build_object('id',ph.id,'file_id',ph.file_id,'shot',ph.shot,'code',ph.challenge_code,'lat',ph.lat,'lng',ph.lng,'captured_at',ph.captured_at,
        'gps_miles_from_base', CASE WHEN ph.lat IS NULL THEN NULL ELSE round((${milesSql("p.lat", "p.lng", "ph.")})::numeric, 1) END) ORDER BY ph.id)
        FROM asset_photos ph WHERE ph.asset_id=a.id), '[]') AS photos
    FROM assets a JOIN providers p ON p.id=a.provider_id WHERE a.status='pending' ORDER BY a.submitted_at LIMIT 100`);
  const docs = (await q(`SELECT p.id, p.name, p.city, p.state, p.usdot, p.insurance_expires_at, p.license_file, p.insurance_file, p.docs_status, p.docs_note, p.categories,
        COALESCE((SELECT json_agg(json_build_object('kind',pp.kind,'file_id',pp.file_id,'expires_at',pp.expires_at)) FROM provider_policies pp WHERE pp.provider_id=p.id), '[]') AS policies
      FROM providers p WHERE p.docs_status='pending' ORDER BY p.id LIMIT 100`)).map((d) => ({ ...d, required_policies: requiredPolicies(d.categories) }));
  const mismatches = await q(`SELECT r.id, r.service, r.arrived_at, r.customer_match_note, r.arrival_photo, p.id AS provider_id, p.name AS provider_name, a.title AS asset_title
      FROM requests r JOIN providers p ON p.id=r.accepted_provider_id LEFT JOIN assets a ON a.id=r.arrival_asset_id
     WHERE r.customer_match = false ORDER BY r.arrived_at DESC LIMIT 50`);
  const expiring = await q(`SELECT a.id, a.title, a.expires_at, p.name AS provider_name FROM assets a JOIN providers p ON p.id=a.provider_id
      WHERE a.status='approved' AND a.expires_at < now() + interval '14 days' ORDER BY a.expires_at LIMIT 50`);
  res.json({ assets, docs, mismatches, expiring });
}));

adminRouter.post("/assets/:id/decision", requireAdminRole("operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(500).default("") }), req.body);
  if (b.decision === "reject" && b.note.length < 3) throw bad("Tell the provider what to fix.");
  const a = await one(`UPDATE assets SET status=$2, admin_note=$3, verified_at = CASE WHEN $2='approved' THEN now() END, verified_by = CASE WHEN $2='approved' THEN $4::int END,
      expires_at = CASE WHEN $2='approved' THEN now() + make_interval(days => $5) END
      WHERE id=$1 AND status='pending' RETURNING provider_id, title`, [id, b.decision === "approve" ? "approved" : "rejected", b.note, req.user!.id, RECHECK_DAYS]);
  if (!a) throw conflict("This item isn't waiting for review.");
  // Approved proof photos show on the public profile.
  if (b.decision === "approve") await q("UPDATE files SET public=true WHERE id IN (SELECT file_id FROM asset_photos WHERE asset_id=$1)", [id]);
  await audit(req.user!.id, `asset.${b.decision}`, `asset:${id}`, { title: a.title, note: b.note });
  toProvider(a.provider_id, "business", {});
  res.json({ ok: true });
}));

adminRouter.post("/providers/:id/docs", requireAdminRole("operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(500).default("") }), req.body);
  if (b.decision === "reject" && b.note.length < 3) throw bad("Tell the provider what to fix.");
  // Batch 1: approval needs every insurance the business's services require (GL always; Garagekeepers for repair/tires; On-hook for towing).
  if (b.decision === "approve") {
    const cur = await one("SELECT categories FROM providers WHERE id=$1", [id]);
    if (!cur) throw notFound();
    const have = new Set((await q<{ kind: string }>("SELECT kind FROM provider_policies WHERE provider_id=$1 AND file_id IS NOT NULL AND (expires_at IS NULL OR expires_at >= current_date)", [id])).map((x) => x.kind));
    const missing = requiredPolicies(cur.categories).filter((k) => !have.has(k));
    if (missing.length) throw bad(`Missing insurance: ${missing.join(", ").replace(/_/g, " ")}. Ask the provider to upload it before approving.`);
  }
  // S5: approving the documents also clears a duplicate-USDOT hold (staff checked which business owns the number).
  const p = await one("UPDATE providers SET docs_status=$2, docs_note=$3, usdot_clash = CASE WHEN $2='approved' THEN false ELSE usdot_clash END WHERE id=$1 RETURNING id", [id, b.decision === "approve" ? "approved" : "rejected", b.note]);
  if (p && b.decision === "approve") await q("UPDATE risk_flags SET status='cleared', decided_by=$2, decided_at=now(), admin_note='Documents approved' WHERE provider_id=$1 AND kind='usdot_clash' AND status='open'", [id, req.user!.id]);
  if (!p) throw notFound();
  await audit(req.user!.id, `provider.docs_${b.decision}`, `provider:${id}`, { note: b.note });
  toProvider(id, "business", {});
  res.json({ ok: true });
}));

/* ----- H16 fleet money codes: staff confirm each code with the issuer before the provider is paid ----- */
adminRouter.post("/payments/:id/money-code", requireAdminRole("finance"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ decision: z.enum(["verified", "rejected"]), note: z.string().trim().max(300).default("") }), req.body);
  if (b.decision === "rejected" && b.note.length < 3) throw bad("Say why the code was rejected (the driver sees it).");
  const out = await tx(async (c) => {
    const p = (await c.query("SELECT * FROM payments WHERE id=$1 AND status='pending_verification' FOR UPDATE", [id])).rows[0];
    if (!p) throw conflict("This payment isn't waiting for a code check.");
    if (b.decision === "verified") {
      await c.query(`UPDATE payments SET status='paid', money_code_secret=NULL, verified_by=$2, verified_at=now(),
          payout_hold = CASE WHEN hold_reason LIKE 'Fleet money code%' THEN false ELSE payout_hold END,
          hold_reason = CASE WHEN hold_reason LIKE 'Fleet money code%' THEN 'Money code checked by staff' ELSE hold_reason END WHERE id=$1`, [id, req.user!.id]);
      await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'paid',$2,'Fleet money code checked by HeyBigTruck. Paid with Protected Payment.')", [p.request_id, req.user!.id]);
    } else {
      // The job goes back to "quote sent" so the driver (or dispatcher) can pay another way.
      await c.query("DELETE FROM payments WHERE id=$1", [id]);
      await c.query("UPDATE quotes SET status='sent', decided_at=NULL WHERE id=$1", [p.quote_id]);
      await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'payment_rejected',$2,$3)", [p.request_id, req.user!.id, "Money code rejected: " + b.note]);
    }
    return p;
  });
  await audit(req.user!.id, `payment.money_code_${b.decision}`, `request:${out.request_id}`, { note: b.note, last4: out.card_last4 });
  toUser(out.customer_id, "request", { requestId: out.request_id });
  toProvider(out.provider_id, "request", { requestId: out.request_id });
  res.json({ ok: true });
}));

/* ----- D2 disputes ----- */
adminRouter.get("/disputes", h(async (_req, res) => {
  res.json(await q(`SELECT d.*, r.service, r.vin, r.unit_number, pm.total_cents, pm.card_brand, pm.payer, pm.payer_name, p.name AS provider_name, p.id AS provider_id, u.name AS customer_name
      FROM disputes d JOIN requests r ON r.id=d.request_id JOIN payments pm ON pm.id=d.payment_id JOIN providers p ON p.id=pm.provider_id JOIN users u ON u.id=r.customer_id
      ORDER BY (d.status='open') DESC, d.created_at DESC LIMIT 300`));
}));
adminRouter.post("/disputes/:id", requireAdminRole("finance", "operations"), h(async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ decision: z.enum(["refund_full", "refund_partial", "denied"]), refundCents: z.number().int().min(1).optional(),
    note: z.string().trim().min(5, "Explain the decision (both sides see it)").max(1000) }), req.body);
  const out = await tx(async (c) => {
    const d = (await c.query(`SELECT d.*, pm.total_cents, pm.provider_id, pm.customer_id FROM disputes d JOIN payments pm ON pm.id=d.payment_id WHERE d.id=$1 AND d.status='open' FOR UPDATE OF d`, [id])).rows[0];
    if (!d) throw conflict("This dispute is already decided.");
    const refund = b.decision === "refund_full" ? d.total_cents : b.decision === "refund_partial" ? (b.refundCents ?? 0) : 0;
    if (b.decision === "refund_partial" && (refund <= 0 || refund >= d.total_cents)) throw bad("A partial refund must be more than $0 and less than the total.");
    await c.query("UPDATE disputes SET status=$2, refund_cents=$3, decision_note=$4, decided_by=$5, decided_at=now() WHERE id=$1", [id, b.decision, refund, b.note, req.user!.id]);
    // Demo: the refund is recorded, not sent. Live: Stripe refund on the charge.
    await c.query(`UPDATE payments SET refunded_cents=$2, status = CASE WHEN $2 >= total_cents THEN 'refunded' WHEN $2 > 0 THEN 'partially_refunded' ELSE status END,
        payout_hold = CASE WHEN hold_reason LIKE 'Dispute opened%' THEN false ELSE payout_hold END,
        hold_reason = CASE WHEN hold_reason LIKE 'Dispute opened%' THEN 'Dispute decided' ELSE hold_reason END WHERE id=$1`, [d.payment_id, refund]);
    const label = b.decision === "refund_full" ? "Full refund" : b.decision === "refund_partial" ? `Partial refund $${(refund / 100).toFixed(2)}` : "No refund";
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'dispute_decided',$2,$3)", [d.request_id, req.user!.id, `${label}: ${b.note}`]);
    return d;
  });
  await audit(req.user!.id, `dispute.${b.decision}`, `request:${out.request_id}`, { note: b.note });
  toUser(out.customer_id, "request", { requestId: out.request_id });
  toProvider(out.provider_id, "request", { requestId: out.request_id });
  res.json({ ok: true });
}));

/* ----- H17 every text the app sent (or simulated) ----- */
adminRouter.get("/sms", h(async (_req, res) => {
  res.json(await q(`SELECT s.id, s.kind, s.body, s.simulated, s.status, s.send_at, s.created_at, '•••' || right(s.to_phone, 4) AS to_phone, u.name AS user_name
      FROM sms_log s LEFT JOIN users u ON u.id=s.user_id ORDER BY s.id DESC LIMIT 200`));
}));

/** F4 + F9 flags: chat that tries to leave the app, pins far from the phone, and "didn't match" answers. */
adminRouter.get("/flags", h(async (_req, res) => {
  const chats = await q(`SELECT m.id, m.request_id, m.body, m.flag, m.created_at, u.name AS sender_name, u.kind AS sender_kind
      FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.flag <> '' ORDER BY m.created_at DESC LIMIT 100`);
  const locations = await q(`SELECT r.id, r.service, r.status, r.location_flag, r.created_at, r.address, u.name AS customer_name, u.phone AS customer_phone, u.created_at AS customer_since
      FROM requests r JOIN users u ON u.id=r.customer_id WHERE r.location_flag LIKE 'mismatch%' ORDER BY r.created_at DESC LIMIT 100`);
  res.json({ chats, locations });
}));

/* ----- Attack lab (demo app only): realistic attacks against a private copy of the API ----- */
adminRouter.get("/lab", h(async (_req, res) => {
  const runs = await q(`SELECT l.id, l.scenario, l.passed, l.failed, l.created_at, u.name AS run_by_name FROM lab_runs l LEFT JOIN users u ON u.id=l.run_by ORDER BY l.created_at DESC LIMIT 50`);
  res.json({ enabled: config.demoMode && config.appEnv === "demo", scenarios: Object.entries(SCENARIOS).map(([id, v]) => ({ id, ...v })), runs });
}));
adminRouter.get("/lab/runs/:id", h(async (req, res) => {
  const r = await one("SELECT * FROM lab_runs WHERE id=$1", [idParam(req.params.id)]);
  if (!r) throw notFound();
  res.json(r);
}));
adminRouter.post("/lab/run", requireAdminRole("operations"), h(async (req, res) => {
  if (!config.demoMode || config.appEnv !== "demo") throw forbidden("The attack lab runs only in the demo app.");
  const { scenario } = parse(z.object({ scenario: z.enum(Object.keys(SCENARIOS) as [ScenarioId, ...ScenarioId[]]) }), req.body);
  const { createApp } = await import("../app.ts");
  try {
    const report = await runScenario(scenario, req.user!.id, bootWith(createApp));
    await audit(req.user!.id, "lab.run", scenario, { passed: report.passed, failed: report.failed });
    res.json(report);
  } catch (e: any) { if (e.status === 409) throw conflict(e.message); throw e; }
}));

adminRouter.get("/staff", h(async (_req, res) => {
  res.json(await q("SELECT id, name, email, admin_role, created_at FROM users WHERE kind='admin' ORDER BY id"));
}));

adminRouter.post("/staff/:id/role", requireAdminRole(), h(async (req, res) => {
  const id = idParam(req.params.id);
  const { role } = parse(z.object({ role: z.enum(["owner", "operations", "support", "finance"]) }), req.body);
  if (id === req.user!.id) throw bad("You can't change your own role.");
  const r = await one("UPDATE users SET admin_role=$1 WHERE id=$2 AND kind='admin' RETURNING id", [role, id]);
  if (!r) throw notFound();
  await audit(req.user!.id, "staff.role", `user:${id}`, { role });
  res.json({ ok: true });
}));

adminRouter.get("/audit", h(async (_req, res) => {
  res.json(await q(`SELECT a.*, u.name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 300`));
}));

/** Demo only: wipe and reload the sample data. */
adminRouter.post("/reset-demo", requireAdminRole(), h(async (req, res) => {
  if (!config.demoMode || config.appEnv !== "demo") throw forbidden("Reset is only available in the demo app.");
  const { seed } = await import("../seed.ts");
  await seed();
  res.json({ ok: true });
}));
