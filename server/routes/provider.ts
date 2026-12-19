import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { one, q, tx } from "../db.ts";
import { bad, conflict, forbidden, h, HttpError, notFound, parse } from "../lib/http.ts";
import { audit, normalizePhone, requireKind, requireProviderRole } from "../lib/auth.ts";
import { approx } from "../lib/access.ts";
import { notifyTaken } from "../lib/dispatch.ts";
import { toAdmins, toUser } from "../lib/realtime.ts";
import { BRANDS, BUSINESS_TYPES, SERVICE_IDS, PILOT_SERVICE_IDS, POLICY_KINDS, requiredPolicies } from "../../shared/constants.ts";
const POLICY_KIND_IDS = POLICY_KINDS.map((k) => k.id) as [typeof POLICY_KINDS[number]["id"], ...typeof POLICY_KINDS[number]["id"][]];
import { miles } from "../lib/geo.ts";
import { etaMinutes } from "../lib/verify.ts";
import { trustFor } from "../lib/trust.ts";
import { assetRouter } from "./assets.ts";
import { discountLabel, discountsFor, priceQuote } from "../lib/pricing.ts";
import { getSettings } from "../lib/settings.ts";
import { addFlag, enforced, providerRisk } from "../lib/risk.ts";

export const providerRouter = Router();
providerRouter.use(requireKind("provider"));
const pid = (req: any): number => req.user.provider_id;
providerRouter.use("/assets", assetRouter);

providerRouter.get("/business", h(async (req, res) => {
  const p = await one(`SELECT p.*, pl.name AS plan_name, pl.price_cents, pl.radius_miles AS plan_radius, pl.max_categories, pl.badge,
      COALESCE((SELECT avg((speed+price+quality+communication)/4.0) FROM reviews WHERE provider_id=p.id AND NOT hidden),0)::float AS rating,
      (SELECT count(*) FROM reviews WHERE provider_id=p.id AND NOT hidden)::int AS review_count
    FROM providers p JOIN plans pl ON pl.tier=p.tier WHERE p.id=$1`, [pid(req)]);
  // Disclosure: every discount admin set on this business, so the provider knows what they are funding.
  const discounts = await q(`SELECT id, kind, percent, amount_cents, services, label, starts_at, ends_at, active FROM discounts
      WHERE scope='provider' AND provider_id=$1 ORDER BY active DESC, created_at DESC`, [pid(req)]);
  const trust = (await trustFor([pid(req)])).get(pid(req)) ?? null;
  const policies = await q("SELECT kind, file_id, expires_at::text AS expires_at FROM provider_policies WHERE provider_id=$1", [pid(req)]);
  res.json({ ...p, discounts: discounts.map((d) => ({ ...d, display: discountLabel(d) })), trust, policies, required_policies: requiredPolicies(p.categories) });
}));

const profileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  businessType: z.enum(BUSINESS_TYPES),
  categories: z.array(z.enum(SERVICE_IDS)).min(1).max(6),
  about: z.string().trim().max(1500).default(""),
  city: z.string().trim().max(60), state: z.string().trim().length(2).toUpperCase(),
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  radiusMiles: z.number().int().min(5).max(500),
  open247: z.boolean(), hours: z.string().trim().max(120).default(""),
  mobileService: z.boolean(),
  brands: z.array(z.enum(BRANDS)).max(BRANDS.length).default([]),
  yearsInBusiness: z.number().int().min(0).max(150),
  rateGuide: z.string().trim().max(300).default(""),
  photos: z.array(z.number().int().positive()).max(8).default([]),
  licenseFile: z.number().int().positive().nullable().optional(),
  insuranceFile: z.number().int().positive().nullable().optional(),
  usdot: z.string().trim().regex(/^\d{0,8}$/, "USDOT number is digits only").default(""),
  insuranceExpiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // H14: insurance by type, each with its own expiry.
  policies: z.array(z.object({ kind: z.enum(POLICY_KIND_IDS), fileId: z.number().int().positive().nullable(),
    expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() })).max(3).optional(),
});

providerRouter.put("/business", requireProviderRole("owner"), h(async (req, res) => {
  const b = parse(profileSchema, req.body);
  const plan = await one("SELECT pl.* FROM providers p JOIN plans pl ON pl.tier=p.tier WHERE p.id=$1", [pid(req)]);
  // D1 pilot: with subscriptions off every provider is on the free plan, with no cap on services or area.
  const pilot = !(await getSettings()).subscriptions_enabled;
  const radiusCap = pilot ? 500 : plan.radius_miles;
  // D3 pilot: no new Parts / Rental / Financing listings while the switch is off (existing ones can stay).
  if (!(await getSettings()).extra_services_enabled) {
    const had = (await one("SELECT categories FROM providers WHERE id=$1", [pid(req)]))?.categories ?? [];
    if (b.categories.some((c) => !PILOT_SERVICE_IDS.includes(c) && !had.includes(c))) throw bad("HeyBigTruck covers Repair, Tires and Towing right now.");
  }
  if (b.policies) {
    for (const pol of b.policies) if (pol.expiresAt && new Date(pol.expiresAt) < new Date()) throw bad("One of those insurance policies has already expired. Upload your current policy.");
    const gl = b.policies.find((x) => x.kind === "general_liability");
    if (gl?.fileId) b.insuranceFile = gl.fileId;
    const dates = b.policies.map((x) => x.expiresAt).filter(Boolean).sort() as string[];
    if (dates.length) b.insuranceExpiresAt = dates[0]; // the earliest expiry decides when documents lapse (hourly job)
  }
  if (!pilot && b.categories.length > plan.max_categories) throw bad(`Your ${plan.name} plan covers ${plan.max_categories} categor${plan.max_categories === 1 ? "y" : "ies"}. Upgrade to add more.`);
  const files = [...b.photos, b.licenseFile, b.insuranceFile, ...(b.policies ?? []).map((x) => x.fileId)].filter((x): x is number => !!x);
  if (files.length) {
    const own = await one<{ n: number }>("SELECT count(DISTINCT id)::int n FROM files WHERE id = ANY($1) AND owner_id IN (SELECT id FROM users WHERE provider_id=$2)", [files, pid(req)]);
    if (own?.n !== new Set(files).size) throw forbidden("You can only attach your own files.");
  }
  await q("UPDATE files SET public=true WHERE id = ANY($1)", [b.photos]);
  // F5: new or changed documents go back to "pending" until HeyBigTruck checks them.
  const cur = await one("SELECT license_file, insurance_file, usdot, insurance_expires_at::text AS ins FROM providers WHERE id=$1", [pid(req)]);
  let policiesChanged = false;
  if (b.policies) {
    const old = await q("SELECT kind, file_id, expires_at::text AS e FROM provider_policies WHERE provider_id=$1", [pid(req)]);
    for (const pol of b.policies) {
      const o = old.find((x) => x.kind === pol.kind);
      if ((o?.file_id ?? null) !== pol.fileId || (o?.e ?? null) !== pol.expiresAt) policiesChanged = true;
      await q(`INSERT INTO provider_policies(provider_id,kind,file_id,expires_at) VALUES ($1,$2,$3,$4)
          ON CONFLICT (provider_id,kind) DO UPDATE SET file_id=$3, expires_at=$4`, [pid(req), pol.kind, pol.fileId, pol.expiresAt]);
    }
  }
  const docsChanged = policiesChanged || (b.licenseFile && b.licenseFile !== cur.license_file) || (b.insuranceFile && b.insuranceFile !== cur.insurance_file)
    || b.usdot !== cur.usdot || (b.insuranceExpiresAt ?? null) !== (cur.ins ?? null);
  if (b.insuranceExpiresAt && new Date(b.insuranceExpiresAt) < new Date()) throw bad("That insurance has already expired. Upload your current policy.");
  // Batch 1: docs go to review only when the licence and every insurance this business needs (by its services) are on file.
  const need = requiredPolicies(b.categories);
  const haveRows = await q<{ kind: string }>("SELECT kind FROM provider_policies WHERE provider_id=$1 AND file_id IS NOT NULL", [pid(req)]);
  const has: Record<string, boolean> = Object.fromEntries(haveRows.map((x) => [x.kind, true]));
  if (b.insuranceFile ?? cur.insurance_file) has.general_liability = true;
  const docsComplete = !!(b.licenseFile ?? cur.license_file) && need.every((k) => has[k]);
  await q(`UPDATE providers SET name=$1,business_type=$2,categories=$3,about=$4,city=$5,state=$6,lat=$7,lng=$8,radius_miles=$9,open_24_7=$10,hours=$11,
      mobile_service=$12,brands=$13,years_in_business=$14,rate_guide=$15,photos=$16,
      license_file=COALESCE($17,license_file), insurance_file=COALESCE($18,insurance_file), usdot=$20, insurance_expires_at=$21,
      docs_status = CASE WHEN $22 AND $23 THEN 'pending' ELSE docs_status END WHERE id=$19`,
    [b.name, b.businessType, b.categories, b.about, b.city, b.state, b.lat, b.lng, Math.min(b.radiusMiles, radiusCap), b.open247, b.hours,
     b.mobileService, b.brands, b.yearsInBusiness, b.rateGuide, b.photos.map((id) => `/api/files/${id}`), b.licenseFile ?? null, b.insuranceFile ?? null, pid(req),
     b.usdot, b.insuranceExpiresAt ?? null, !!docsChanged, docsComplete]);
  if (docsChanged) toAdmins("verification", { providerId: pid(req) });
  // S5: the same USDOT number on two businesses sends both to review; neither takes new jobs until HeyBigTruck clears it.
  if (b.usdot && b.usdot !== cur.usdot) {
    const others = await q<{ id: number }>("SELECT id FROM providers WHERE usdot=$1 AND id<>$2", [b.usdot, pid(req)]);
    if (others.length) {
      const ids = [pid(req), ...others.map((o) => o.id)];
      await q("UPDATE providers SET usdot_clash=true, docs_status='pending', docs_note='USDOT number is also used by another business. HeyBigTruck is checking it.' WHERE id = ANY($1)", [ids]);
      for (const i of ids) await addFlag("usdot_clash", { providerId: i, detail: `USDOT ${b.usdot} on providers ${ids.join(", ")}` });
      toAdmins("verification", { providerId: pid(req) });
    }
  }
  await audit(req.user!.id, "provider.profile_update", `provider:${pid(req)}`);
  res.json({ ok: true, radiusCapped: b.radiusMiles > radiusCap ? radiusCap : null, missingInsurance: need.filter((k) => !has[k]) });
}));

/** Grab-style feed: requests this business was alerted about that are still open. No customer contact details here. */
providerRouter.get("/offers", h(async (req, res) => {
  const p = await one("SELECT status FROM providers WHERE id=$1", [pid(req)]);
  if (p?.status !== "approved") return res.json({ status: p?.status, offers: [] });
  const rows = await q(`SELECT r.id, r.customer_id, r.mode, r.service, r.truck_type, r.truck_details, r.description, r.urgency, r.expires_at, r.created_at, r.lat, r.lng,
        r.intake, (r.location_flag LIKE 'mismatch%') AS location_warning,
        array_length(r.photos,1) AS photo_count, o.distance_miles, o.notify_at
      FROM request_offers o JOIN requests r ON r.id=o.request_id
     WHERE o.provider_id=$1 AND o.status='pending' AND o.notify_at<=now() AND r.status='open' AND r.expires_at>now()
     ORDER BY (r.urgency='urgent') DESC, r.expires_at ASC LIMIT 50`, [pid(req)]);
  // Disclose before accepting which discounts this job would carry (the provider pays for them).
  const offers = await Promise.all(rows.map(async ({ lat, lng, customer_id, ...r }) => ({
    ...r, approx_lat: approx(lat), approx_lng: approx(lng),
    discounts: (await discountsFor(pid(req), customer_id, r.service)).map((d) => ({ scope: d.scope, label: discountLabel(d) })),
  })));
  res.json({ status: "approved", offers });
}));

/** Accept: first business wins. A single conditional UPDATE makes this race-safe. */
providerRouter.post("/offers/:id/accept", requireProviderRole("owner", "dispatcher"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const me = await one("SELECT usdot_clash FROM providers WHERE id=$1", [pid(req)]);
  if (me?.usdot_clash) throw new HttpError(403, "Your USDOT number is being checked by HeyBigTruck. You can take new jobs once it's cleared.", "usdot_review");
  // S10: only NEW accepts are blocked for a very high risk score (enforce mode). Jobs already under way are never stopped.
  if (await enforced((await providerRisk([pid(req)])).get(pid(req)), "block"))
    throw new HttpError(403, "Your account is under review by HeyBigTruck. Jobs you already have can be finished.", "risk_block");
  const result = await tx(async (c) => {
    const offer = await c.query("SELECT 1 FROM request_offers WHERE request_id=$1 AND provider_id=$2 AND status='pending' AND notify_at<=now()", [id, pid(req)]);
    if (!offer.rowCount) throw notFound("Request not found.");
    const won = await c.query(`UPDATE requests SET status='accepted', accepted_provider_id=$2, accepted_at=now()
        WHERE id=$1 AND status='open' AND expires_at>now() RETURNING id, customer_id`, [id, pid(req)]);
    if (!won.rowCount) throw new HttpError(409, "Another provider already took this request, or it expired.", "taken");
    await c.query("UPDATE request_offers SET status = CASE WHEN provider_id=$2 THEN 'won' ELSE 'taken' END WHERE request_id=$1 AND status='pending'", [id, pid(req)]);
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'accepted',$2,$3)", [id, req.user!.id, `Accepted by ${req.user!.company || "provider"}`]);
    return won.rows[0];
  });
  // Keep the business's average reply time current.
  await q(`UPDATE providers SET avg_reply_minutes = sub.m FROM (SELECT GREATEST(1, round(avg(extract(epoch FROM accepted_at - created_at)/60)))::int m
              FROM requests WHERE accepted_provider_id=$1 AND accepted_at IS NOT NULL) sub WHERE id=$1`, [pid(req)]);
  toUser(result.customer_id, "request", { requestId: id });
  toAdmins("request", { requestId: id });
  await notifyTaken(id, pid(req));
  await linkCheck(id, result.customer_id, pid(req));
  res.json({ ok: true });
}));

providerRouter.post("/offers/:id/decline", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const r = await one("UPDATE request_offers SET status='declined' WHERE request_id=$1 AND provider_id=$2 AND status='pending' RETURNING request_id", [id, pid(req)]);
  if (!r) throw notFound("Request not found.");
  res.json({ ok: true });
}));

providerRouter.get("/jobs", h(async (req, res) => {
  res.json(await q(`SELECT r.id, r.service, r.truck_type, r.urgency, r.status, r.accepted_at, r.address, r.created_at, u.name AS customer_name,
        EXISTS(SELECT 1 FROM reviews v WHERE v.request_id=r.id) AS reviewed,
        (SELECT provider_payout_cents FROM payments pm WHERE pm.request_id=r.id) AS payout_cents,
        (SELECT platform_cents FROM payments pm WHERE pm.request_id=r.id) AS commission_cents,
        (SELECT status FROM quotes qt WHERE qt.request_id=r.id ORDER BY qt.created_at DESC LIMIT 1) AS quote_status
      FROM requests r JOIN users u ON u.id=r.customer_id WHERE r.accepted_provider_id=$1 ORDER BY r.accepted_at DESC LIMIT 200`, [pid(req)]));
}));

/** Full details, including phone and exact location, only for the business that accepted. */
providerRouter.get("/jobs/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const r = await one(`SELECT r.*, u.name AS customer_name, u.phone AS customer_phone, u.company AS customer_company
      FROM requests r JOIN users u ON u.id=r.customer_id WHERE r.id=$1 AND r.accepted_provider_id=$2`, [id, pid(req)]);
  if (!r) throw notFound("Job not found.");
  // F9: exact spot, phone and the customer's phone GPS are for the active job only. Afterwards the business keeps an approximate record.
  const live = ["accepted", "on_the_way", "in_progress"].includes(r.status);
  delete r.device_lat; delete r.device_lng;
  if (!live) { r.lat = approx(r.lat); r.lng = approx(r.lng); r.customer_phone = null; r.address = r.address ? "(hidden after the job)" : ""; }
  r.location_warning = String(r.location_flag ?? "").startsWith("mismatch"); delete r.location_flag;
  const events = await q("SELECT status, note, created_at FROM request_events WHERE request_id=$1 ORDER BY created_at", [id]);
  const review = await one("SELECT speed, price, quality, communication, truck_condition, honesty, body, created_at FROM reviews WHERE request_id=$1 AND NOT hidden", [id]);
  const report = await one("SELECT status, reason FROM reports WHERE request_id=$1 AND provider_id=$2", [id, pid(req)]);
  const quote = await one("SELECT * FROM quotes WHERE request_id=$1 AND provider_id=$2 ORDER BY created_at DESC LIMIT 1", [id, pid(req)]);
  const payment = await one(`SELECT total_cents, provider_payout_cents, platform_cents AS commission_cents, discount_cents, simulated, status, created_at, card_brand, payer, payer_name, payout_hold, refunded_cents
      FROM payments WHERE request_id=$1 AND provider_id=$2`, [id, pid(req)]);
  const dispute = await one("SELECT reason, details, status, refund_cents, decision_note, provider_response, created_at, decided_at FROM disputes WHERE request_id=$1", [id]);
  const payLink = await one("SELECT sent_to_name, created_at FROM pay_links WHERE request_id=$1 AND paid_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1", [id]);
  const discounts = (await discountsFor(pid(req), r.customer_id, r.service)).map((d) => ({ scope: d.scope, label: discountLabel(d) }));
  res.json({ ...r, events, review, report, quote, payment, discounts, dispute, pay_link: payLink });
}));

const quoteBody = z.object({ amountCents: z.number().int().min(100, "Quote must be at least $1").max(10_000_000), note: z.string().trim().max(500).default("") });

/** Preview what the customer will pay and what the business will receive, before sending. */
providerRouter.post("/jobs/:id/quote-preview", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(quoteBody, req.body);
  const r = await one("SELECT customer_id, service FROM requests WHERE id=$1 AND accepted_provider_id=$2", [id, pid(req)]);
  if (!r) throw notFound("Job not found.");
  res.json(await priceQuote(pid(req), r.customer_id, r.service, b.amountCents));
}));

/** Send (or replace) a quote. Pricing is computed and frozen on the server. */
providerRouter.post("/jobs/:id/quote", requireProviderRole("owner", "dispatcher"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(quoteBody, req.body);
  const out = await tx(async (c) => {
    const rr = await c.query("SELECT id, customer_id, service, status FROM requests WHERE id=$1 AND accepted_provider_id=$2 FOR UPDATE", [id, pid(req)]);
    const r = rr.rows[0];
    if (!r) throw notFound("Job not found.");
    if (!["accepted", "on_the_way", "in_progress"].includes(r.status)) throw conflict("You can only quote an active job.");
    if ((await c.query("SELECT 1 FROM payments WHERE request_id=$1", [id])).rowCount) throw conflict("This job is already paid.");
    const p = await priceQuote(pid(req), r.customer_id, r.service, b.amountCents);
    // S7: compare with the FIRST quote on this job; a big jump is shown to the customer before they pay again.
    const first = (await c.query("SELECT quote_cents FROM quotes WHERE request_id=$1 ORDER BY created_at, id LIMIT 1", [id])).rows[0];
    const jump = first ? Math.max(0, Math.round((100 * (b.amountCents - first.quote_cents)) / first.quote_cents)) : 0;
    await c.query("UPDATE quotes SET status='replaced', decided_at=now() WHERE request_id=$1 AND status='sent'", [id]);
    const ins = await c.query(`INSERT INTO quotes(request_id,provider_id,created_by,quote_cents,note,markup_percent,markup_cents,fee_cents,discount_cents,discounts,total_cents,provider_payout_cents,platform_cents,jump_percent)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [id, pid(req), req.user!.id, p.quote_cents, b.note, p.markup_percent, p.markup_cents, p.fee_cents, p.discount_cents, JSON.stringify(p.discounts), p.total_cents, p.provider_payout_cents, p.platform_cents, jump]);
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'quote_sent',$2,$3)", [id, req.user!.id, `Quote: $${(p.total_cents / 100).toFixed(2)} total`]);
    return { customerId: r.customer_id, quoteId: ins.rows[0].id, jump_percent: jump, ...p };
  });
  const { price_jump_percent } = await getSettings();
  if (out.jump_percent >= price_jump_percent) await addFlag("price_jump", { requestId: id, providerId: pid(req), detail: `New quote is ${out.jump_percent}% above the first` });
  await audit(req.user!.id, "quote.sent", `request:${id}`, { quoteId: out.quoteId, quote: out.quote_cents, total: out.total_cents });
  toUser(out.customerId, "request", { requestId: id });
  res.status(201).json(out);
}));

/** F3: tell the customer what you're bringing (parts and tools), so the first visit can fix it. */
providerRouter.post("/jobs/:id/prep", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ items: z.array(z.string().trim().min(1).max(60)).max(20), note: z.string().trim().max(500).default("") }), req.body);
  const r = await one(`UPDATE requests SET prep_items=$3, prep_note=$4 WHERE id=$1 AND accepted_provider_id=$2 AND status IN ('accepted','on_the_way','in_progress')
      RETURNING customer_id`, [id, pid(req), [...new Set(b.items)], b.note]);
  if (!r) throw notFound("Job not found.");
  await q("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'prep',$2,$3)", [id, req.user!.id, `Bringing: ${b.items.join(", ") || "nothing listed"}`]);
  toUser(r.customer_id, "request", { requestId: id });
  res.json({ ok: true });
}));

/** F2: live location while on the way. The customer sees the moving pin and ETA; it is cleared on arrival. */
providerRouter.post("/jobs/:id/location", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
  const r = await one("SELECT customer_id, lat, lng, status, track_at, track_lat, track_lng, gps_jumps FROM requests WHERE id=$1 AND accepted_provider_id=$2", [id, pid(req)]);
  if (!r) throw notFound("Job not found.");
  if (r.status !== "on_the_way") throw conflict("Live location is shared only while you're on the way.");
  if (r.track_at && Date.now() - new Date(r.track_at).getTime() < 4000) return res.json({ ok: true, throttled: true });
  // S3: a ping implying a speed no truck can do is ignored (the customer keeps the last good pin). One bad ping is normal
  // in rural dead zones, so only the second one raises a flag. Never blocks the job.
  if (r.track_at && r.track_lat != null) {
    const hours = Math.max((Date.now() - new Date(r.track_at).getTime()) / 3600e3, 1 / 3600);
    const mph = miles(r.track_lat, r.track_lng, b.lat, b.lng) / hours;
    const { gps_max_mph } = await getSettings();
    if (mph > gps_max_mph) {
      const n = (await one<{ gps_jumps: number }>("UPDATE requests SET gps_jumps=gps_jumps+1 WHERE id=$1 RETURNING gps_jumps", [id]))!.gps_jumps;
      if (n >= 2) await addFlag("gps_jump", { requestId: id, providerId: pid(req), detail: `${n} impossible jumps (last ~${Math.round(mph)} mph)` });
      return res.json({ ok: true, ignored: true, reason: "impossible_jump" });
    }
  }
  const eta = etaMinutes(miles(b.lat, b.lng, r.lat, r.lng));
  await q("UPDATE requests SET track_lat=$2, track_lng=$3, track_at=now(), eta_minutes=$4 WHERE id=$1", [id, b.lat, b.lng, eta]);
  toUser(r.customer_id, "track", { requestId: id, lat: b.lat, lng: b.lng, eta_minutes: eta });
  res.json({ ok: true, eta_minutes: eta });
}));

/** F6: arrival photo, taken live at the truck, of the vehicle that came. The customer then confirms it matches the profile. */
providerRouter.post("/jobs/:id/arrive", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ fileId: z.number().int().positive(), assetId: z.number().int().positive().nullable().default(null),
    lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() }), req.body);
  const f = await one(`SELECT f.id, f.mime, f.created_at FROM files f JOIN users u ON u.id=f.owner_id WHERE f.id=$1 AND u.provider_id=$2`, [b.fileId, pid(req)]);
  if (!f || !f.mime.startsWith("image/")) throw forbidden("Take the arrival photo in the app.");
  if (Date.now() - new Date(f.created_at).getTime() > 15 * 60_000) throw bad("Arrival photos must be taken now, not uploaded from earlier.");
  if (b.assetId && !(await one("SELECT 1 FROM assets WHERE id=$1 AND provider_id=$2 AND status='approved'", [b.assetId, pid(req)])))
    throw bad("Pick one of your verified trucks.");
  const out = await tx(async (c) => {
    // S4: where the phone was when "Arrived" was tapped, compared with the job pin. Shown, never blocks.
    const gps = b.lat != null && b.lng != null;
    const r = await c.query(`UPDATE requests SET arrival_photo=$3, arrival_asset_id=$4, arrived_at=now(), status='in_progress', track_lat=NULL, track_lng=NULL, track_at=NULL, eta_minutes=NULL,
          arrival_gps=$5, arrival_miles = CASE WHEN $5 THEN round((3958.8 * 2 * asin(sqrt(power(sin(radians(lat - $6::float) / 2), 2) + cos(radians($6::float)) * cos(radians(lat)) * power(sin(radians(lng - $7::float) / 2), 2))))::numeric, 2) END
        WHERE id=$1 AND accepted_provider_id=$2 AND status IN ('accepted','on_the_way') RETURNING customer_id, arrival_miles`, [id, pid(req), b.fileId, b.assetId, gps, b.lat ?? 0, b.lng ?? 0]);
    if (!r.rowCount) throw conflict("This job isn't waiting for an arrival.");
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'in_progress',$2,'Arrived (arrival photo taken)')", [id, req.user!.id]);
    return r.rows[0];
  });
  const { arrival_max_miles } = await getSettings();
  const far = out.arrival_miles != null && Number(out.arrival_miles) > arrival_max_miles;
  if (out.arrival_miles == null) await addFlag("arrival_no_gps", { requestId: id, providerId: pid(req), detail: "No phone location at arrival" });
  else if (far) await addFlag("arrival_far", { requestId: id, providerId: pid(req), detail: `Arrived ${Number(out.arrival_miles).toFixed(1)} mi from the pin` });
  toUser(out.customer_id, "request", { requestId: id });
  toAdmins("request", { requestId: id });
  res.json({ ok: true, arrival_miles: out.arrival_miles == null ? null : Number(out.arrival_miles), far });
}));

const NEXT: Record<string, string[]> = { accepted: ["on_the_way", "in_progress"], on_the_way: ["in_progress"], in_progress: ["done"] };
providerRouter.post("/jobs/:id/status", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ status: z.enum(["on_the_way", "in_progress", "done"]), note: z.string().trim().max(500).default("") }), req.body);
  const r = await one("SELECT status, customer_id FROM requests WHERE id=$1 AND accepted_provider_id=$2", [id, pid(req)]);
  if (!r) throw notFound("Job not found.");
  if (!NEXT[r.status]?.includes(b.status)) throw conflict(`Can't move a job from "${r.status}" to "${b.status}".`);
  // F6: a provider who drove to the truck must take the arrival photo (that call also starts the work).
  if (r.status === "on_the_way" && b.status === "in_progress") throw new HttpError(409, "Take the arrival photo to start work.", "arrival_photo");
  // Jobs are paid in the app (V3): a job can only be closed once the customer has paid.
  if (b.status === "done" && (await getSettings()).payments_enabled && !(await one("SELECT 1 FROM payments WHERE request_id=$1 AND status='paid'", [id])))
    throw new HttpError(409, "Send a quote and wait for the customer to pay in the app before marking the job done.", "unpaid");
  await tx(async (c) => {
    await c.query(`UPDATE requests SET status=$1, completed_at = CASE WHEN $1='done' THEN now() ELSE completed_at END,
        track_lat=NULL, track_lng=NULL, track_at=NULL, eta_minutes = CASE WHEN $1='on_the_way' THEN eta_minutes ELSE NULL END WHERE id=$2`, [b.status, id]);
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,$2,$3,$4)", [id, b.status, req.user!.id, b.note]);
    if (b.status === "done") await c.query("UPDATE providers SET jobs_completed=jobs_completed+1 WHERE id=$1", [pid(req)]);
  });
  toUser(r.customer_id, "request", { requestId: id });
  toAdmins("request", { requestId: id });
  res.json({ ok: true });
}));

/** Report a customer (no-show, abuse, fake job). This flags the customer for admin review (admin can block the phone number).
 *  Money disputes follow the dispute & refund policy (/policy/disputes), handled by HeyBigTruck, not by this report. */
providerRouter.post("/jobs/:id/report", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ reason: z.string().trim().min(5).max(1000) }), req.body);
  const r = await one("SELECT 1 FROM requests WHERE id=$1 AND accepted_provider_id=$2", [id, pid(req)]);
  if (!r) throw notFound("Job not found.");
  const ins = await one("INSERT INTO reports(request_id,provider_id,reporter_id,reason) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id", [id, pid(req), req.user!.id, b.reason]);
  if (!ins) throw conflict("You already reported this request.");
  const cu = await one("SELECT customer_id FROM requests WHERE id=$1", [id]);
  await addFlag("provider_report", { requestId: id, userId: cu.customer_id, detail: b.reason.slice(0, 200) });
  toAdmins("report", { requestId: id });
  res.status(201).json({ ok: true });
}));

providerRouter.get("/reviews", h(async (req, res) => {
  res.json(await q(`SELECT rv.*, split_part(u.name,' ',1) AS customer_first_name, r.service FROM reviews rv JOIN users u ON u.id=rv.customer_id JOIN requests r ON r.id=rv.request_id
     WHERE rv.provider_id=$1 AND NOT rv.hidden ORDER BY rv.created_at DESC LIMIT 100`, [pid(req)]));
}));

/** S12: one public reply per review, so a provider can answer an unfair or extortion review in their own words. */
providerRouter.post("/reviews/:id/reply", requireProviderRole("owner", "dispatcher"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { reply } = parse(z.object({ reply: z.string().trim().min(2, "Write a reply").max(600) }), req.body);
  const r = await one("UPDATE reviews SET reply=$1, reply_at=now() WHERE id=$2 AND provider_id=$3 AND reply IS NULL RETURNING id", [reply, id, pid(req)]);
  if (!r) throw conflict("You already replied to this review, or it isn't yours.");
  await audit(req.user!.id, "review.reply", `review:${id}`);
  res.json({ ok: true });
}));

/** S9: does one person seem to be on both sides of this job? (same phone, device or connection). Flags only. */
async function linkCheck(requestId: number, customerId: number, providerId: number) {
  const hit = await one(`SELECT
      EXISTS (SELECT 1 FROM users c JOIN users p ON p.provider_id=$2 AND p.phone=c.phone WHERE c.id=$1) AS phone,
      EXISTS (SELECT 1 FROM user_signals a JOIN user_signals b ON a.kind=b.kind AND a.value_hash=b.value_hash JOIN users p ON p.id=b.user_id AND p.provider_id=$2 WHERE a.user_id=$1 AND a.kind='device') AS device,
      EXISTS (SELECT 1 FROM user_signals a JOIN user_signals b ON a.kind=b.kind AND a.value_hash=b.value_hash JOIN users p ON p.id=b.user_id AND p.provider_id=$2 WHERE a.user_id=$1 AND a.kind='ip') AS ip`, [customerId, providerId]);
  if (hit?.phone) await addFlag("shared_phone", { requestId, providerId, detail: "Customer phone matches a provider team member" });
  if (hit?.device) await addFlag("shared_device", { requestId, providerId, detail: "Customer signed in on a provider team member's device" });
  else if (hit?.ip) await addFlag("shared_ip", { requestId, providerId, detail: "Customer and provider signed in from the same connection" });
}

/** D2: the provider gives their side of a dispute once, before HeyBigTruck decides. */
providerRouter.post("/jobs/:id/dispute-response", requireProviderRole("owner", "dispatcher"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ response: z.string().trim().min(10, "Give your side in a sentence or more").max(1500) }), req.body);
  const d = await one(`UPDATE disputes d SET provider_response=$3 FROM requests r WHERE d.request_id=$1 AND r.id=d.request_id AND r.accepted_provider_id=$2
      AND d.status='open' AND d.provider_response='' RETURNING d.id`, [id, pid(req), b.response]);
  if (!d) throw conflict("There's no open dispute waiting for your answer.");
  await audit(req.user!.id, "dispute.provider_response", "request:" + id);
  toAdmins("dispute", { requestId: id });
  res.json({ ok: true });
}));

/** H17 TCPA consent for automated urgent-request texts. Recorded with time and the exact words shown. */
export const SMS_CONSENT_TEXT = "I agree that HeyBigTruck may send automated text messages about urgent job requests to my phone number. Message frequency varies. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not a condition of using HeyBigTruck.";
providerRouter.post("/sms-consent", h(async (req, res) => {
  const b = parse(z.object({ on: z.boolean(), agreedText: z.string().optional() }), req.body);
  if (b.on && b.agreedText !== SMS_CONSENT_TEXT) throw bad("Please read and agree to the text-message terms.");
  if (b.on && !req.user!.phone) throw bad("Add a mobile number to your account first.");
  await q("UPDATE users SET sms_alerts_consent_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1", [req.user!.id, b.on]);
  await audit(req.user!.id, b.on ? "sms.consent_given" : "sms.consent_withdrawn", "user:" + req.user!.id, b.on ? { text: SMS_CONSENT_TEXT, phone: req.user!.phone } : {});
  res.json({ ok: true });
}));

/* ----- Plan & billing (free during the pilot; Stripe test mode is connected later — no real charges) ----- */
providerRouter.get("/plans", h(async (_req, res) => res.json(await q("SELECT * FROM plans ORDER BY sort"))));

providerRouter.post("/plan", requireProviderRole("owner"), h(async (req, res) => {
  const { tier } = parse(z.object({ tier: z.enum(["basic", "pro", "premium"]) }), req.body);
  // D1 pilot: no subscription, so providers can't buy a level; HeyBigTruck staff set it.
  if (!(await getSettings()).subscriptions_enabled) throw new HttpError(409, "Plans are free during the pilot. Paid plans aren't available yet.", "pilot_free");
  const p = await one("SELECT tier, categories FROM providers WHERE id=$1", [pid(req)]);
  const plan = await one("SELECT * FROM plans WHERE tier=$1", [tier]);
  const cats = p.categories.slice(0, plan.max_categories);
  await q("UPDATE providers SET tier=$1, categories=$2, radius_miles=LEAST(radius_miles,$3) WHERE id=$4", [tier, cats, plan.radius_miles, pid(req)]);
  await audit(req.user!.id, "provider.plan_change", `provider:${pid(req)}`, { from: p.tier, to: tier });
  res.json({ ok: true, categoriesTrimmed: p.categories.length > cats.length });
}));

/* ----- L4: privacy requests (business accounts are handled by staff: jobs, payouts and tax records are involved) ----- */
providerRouter.post("/data-request", h(async (req, res) => {
  const b = parse(z.object({ kind: z.enum(["delete", "access"]), note: z.string().trim().max(500).default("") }), req.body);
  if (await one("SELECT 1 FROM data_requests WHERE user_id=$1 AND kind=$2 AND status='pending'", [req.user!.id, b.kind])) throw conflict("We already have this request. Support will contact you.");
  const who = await one("SELECT name, company FROM users WHERE id=$1", [req.user!.id]);
  await q("INSERT INTO data_requests(user_id,kind,who,note) VALUES ($1,$2,$3,$4)", [req.user!.id, b.kind, [who.name, who.company].filter(Boolean).join(", "), b.note]);
  await audit(req.user!.id, `privacy.request_${b.kind}`, `user:${req.user!.id}`);
  toAdmins("privacy", {});
  res.status(201).json({ ok: true });
}));

/* ----- Team ----- */
providerRouter.get("/team", h(async (req, res) => {
  res.json(await q("SELECT id, name, email, phone, provider_role, created_at FROM users WHERE provider_id=$1 ORDER BY id", [pid(req)]));
}));

providerRouter.post("/team", requireProviderRole("owner"), h(async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email().max(120), phone: z.string().max(30),
    role: z.enum(["dispatcher", "technician"]), password: z.string().min(10).max(200),
  }), req.body);
  const phone = normalizePhone(b.phone);
  if (await one("SELECT 1 FROM users WHERE email=$1 OR phone=$2", [b.email, phone])) throw conflict("Someone with this email or phone already has an account.");
  const company = (await one("SELECT name FROM providers WHERE id=$1", [pid(req)])).name;
  const u = await one(`INSERT INTO users(kind,name,email,phone,password_hash,provider_id,provider_role,company)
      VALUES ('provider',$1,$2,$3,$4,$5,$6,$7) RETURNING id`, [b.name, b.email, phone, await bcrypt.hash(b.password, 11), pid(req), b.role, company]);
  await audit(req.user!.id, "provider.team_add", `user:${u.id}`, { role: b.role });
  res.status(201).json({ id: u.id });
}));

providerRouter.delete("/team/:id", requireProviderRole("owner"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  if (id === req.user!.id) throw bad("You can't remove yourself.");
  const r = await one("DELETE FROM users WHERE id=$1 AND provider_id=$2 AND provider_role<>'owner' RETURNING id", [id, pid(req)]);
  if (!r) throw notFound("Team member not found.");
  await audit(req.user!.id, "provider.team_remove", `user:${id}`);
  res.json({ ok: true });
}));
