import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { one, q, tx } from "../db.ts";
import { bad, conflict, forbidden, h, HttpError, notFound, parse } from "../lib/http.ts";
import { requireKind } from "../lib/auth.ts";
import { miles, milesSql } from "../lib/geo.ts";
import { trustFor } from "../lib/trust.ts";
import { alertProviders, createOffers, expiresFor } from "../lib/dispatch.ts";
import { toAdmins, toProvider, toUser } from "../lib/realtime.ts";
import { audit } from "../lib/auth.ts";
import { providerDiscountBadges } from "../lib/pricing.ts";
import { getSettings } from "../lib/settings.ts";
import { addFlag, enforced, userRisk } from "../lib/risk.ts";
import { payQuote } from "../lib/payQuote.ts";
import { deleteCustomer } from "../lib/privacy.ts";
import { INTAKE_SYMPTOMS, isLiveService, LIVE_SERVICE_IDS, SERVICE_IDS, TRUCK_TYPES } from "../../shared/constants.ts";

/* ------------------------------ Public: search + profiles ------------------------------ */
export const publicRouter = Router();

const PUBLIC_PROVIDER = `p.id, p.name, p.business_type, p.categories, p.about, p.city, p.state, p.lat, p.lng, p.radius_miles,
  p.open_24_7, p.hours, p.mobile_service, p.brands, p.years_in_business, p.rate_guide, p.photos, p.tier,
  p.jobs_completed, p.avg_reply_minutes, (p.docs_status='approved') AS verified, pl.badge AS preferred,
  COALESCE(r.avg, 0)::float AS rating, COALESCE(r.n, 0)::int AS review_count,
  (SELECT count(*) FROM assets a WHERE a.provider_id=p.id AND a.status='approved' AND a.kind='truck')::int AS verified_trucks`;
const REVIEW_JOIN = `LEFT JOIN LATERAL (SELECT avg((speed+price+quality+communication)/4.0) AS avg, count(*) AS n FROM reviews WHERE provider_id=p.id AND NOT hidden) r ON true`;

publicRouter.get("/providers", h(async (req, res) => {
  const f = parse(z.object({
    lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180),
    service: z.enum(SERVICE_IDS).optional(),
    maxMiles: z.coerce.number().min(1).max(500).default(100),
    open247: z.enum(["1", "0"]).optional(), mobile: z.enum(["1", "0"]).optional(), verified: z.enum(["1", "0"]).optional(),
    minRating: z.coerce.number().min(0).max(5).optional(), brand: z.string().max(40).optional(),
    sort: z.enum(["recommended", "nearest", "rating", "reply"]).default("recommended"),
    limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0),
  }), req.query);
  const dist = milesSql("$1", "$2", "p.");
  const pilot = (await getSettings()).pilot_free_plans;
  const where = ["p.status='approved'", `${dist} <= $3`, `p.categories && ARRAY[${LIVE_SERVICE_IDS.map((x) => `'${x}'`).join(",")}]::text[]`];
  if (!pilot) where.push("p.subscription IN ('trial','active')");
  if (f.service && !isLiveService(f.service)) { res.json([]); return; }
  const params: unknown[] = [f.lat, f.lng, f.maxMiles];
  if (f.service) { params.push(f.service); where.push(`$${params.length} = ANY(p.categories)`); }
  if (f.open247 === "1") where.push("p.open_24_7");
  if (f.mobile === "1") where.push("p.mobile_service");
  if (f.verified === "1") where.push("p.docs_status='approved'");
  if (f.brand) { params.push(f.brand); where.push(`$${params.length} = ANY(p.brands)`); }
  if (f.minRating) { params.push(f.minRating); where.push(`COALESCE(r.avg,0) >= $${params.length}`); }
  const order = {
    // Batch 1: no paid placement. Verified first, then rating, then distance.
    recommended: "(p.docs_status='approved') DESC, rating DESC, distance ASC",
    nearest: "distance ASC",
    rating: "rating DESC, review_count DESC",
    reply: "CASE WHEN p.avg_reply_minutes=0 THEN 9999 ELSE p.avg_reply_minutes END ASC",
  }[f.sort];
  params.push(f.limit, f.offset);
  const rows = await q(`SELECT ${PUBLIC_PROVIDER}, ${dist}::float AS distance
      FROM providers p JOIN plans pl ON pl.tier=p.tier ${REVIEW_JOIN}
     WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  const ids = rows.map((r) => r.id);
  const [badges, trust] = await Promise.all([providerDiscountBadges(ids), trustFor(ids)]);
  // Batch 1: no paid "Preferred" badge during the pilot (ranking and badges you can't buy).
  res.json(rows.map((r) => ({ ...r, preferred: pilot ? null : r.preferred, discount: badges.get(r.id) ?? null, trust: trust.get(r.id) ?? null })));
}));

publicRouter.get("/providers/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const p = await one(`SELECT ${PUBLIC_PROVIDER},
        COALESCE(s.speed,0)::float AS speed, COALESCE(s.price,0)::float AS price,
        COALESCE(s.quality,0)::float AS quality, COALESCE(s.communication,0)::float AS communication
      FROM providers p JOIN plans pl ON pl.tier=p.tier ${REVIEW_JOIN}
      LEFT JOIN LATERAL (SELECT avg(speed) speed, avg(price) price, avg(quality) quality, avg(communication) communication
                           FROM reviews WHERE provider_id=p.id AND NOT hidden) s ON true
     WHERE p.id=$1 AND p.status='approved'`, [id]);
  if (!p) throw notFound("Provider not found.");
  const reviews = await q(`SELECT rv.id, rv.speed, rv.price, rv.quality, rv.communication, rv.truck_condition, rv.honesty, rv.body, rv.created_at, rv.reply, rv.reply_at, split_part(u.name,' ',1) AS customer_first_name, rq.service
      FROM reviews rv JOIN users u ON u.id=rv.customer_id JOIN requests rq ON rq.id=rv.request_id
     WHERE rv.provider_id=$1 AND NOT rv.hidden ORDER BY rv.created_at DESC LIMIT 30`, [id]);
  const badges = await providerDiscountBadges([id]);
  // F5: only items HeyBigTruck checked are shown as verified, each with its live-captured photos.
  const assets = await q(`SELECT a.id, a.kind, a.title, a.year, a.make, a.model, a.services, a.verified_at,
        COALESCE((SELECT array_agg(ph.file_id ORDER BY ph.id) FROM asset_photos ph WHERE ph.asset_id=a.id AND ph.duplicate_of IS NULL), '{}') AS photo_ids
      FROM assets a WHERE a.provider_id=$1 AND a.status='approved' ORDER BY a.kind, a.verified_at DESC`, [id]);
  if ((await getSettings()).pilot_free_plans) p.preferred = null;
  res.json({ ...p, reviews, discount: badges.get(id) ?? null, assets, trust: (await trustFor([id])).get(id) ?? null });
}));

/* ------------------------------ Customer app ------------------------------ */
export const customerRouter = Router();
customerRouter.use(requireKind("customer"));

const postLimiter = rateLimit({ windowMs: 60 * 60_000, limit: Number(process.env.REQUEST_RATE_LIMIT ?? 20), standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => "u" + req.user!.id, message: { error: "You've posted a lot of requests. Please wait before posting more.", code: "rate_limited" } });

const newRequest = z.object({
  mode: z.enum(["quick", "direct"]),
  providerId: z.number().int().positive().optional(),
  service: z.enum(SERVICE_IDS),
  truckType: z.enum(TRUCK_TYPES),
  truckDetails: z.string().trim().max(200).default(""),
  description: z.string().trim().min(5, "Tell providers what's wrong (5+ characters)").max(2000),
  urgency: z.enum(["urgent", "planned"]),
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  address: z.string().trim().max(200).default(""),
  photos: z.array(z.number().int().positive()).max(6).default([]),
  // Batch 1 fleet fields: the truck from the Truck File, and the fleet's own unit number.
  customerTruckId: z.number().int().positive().nullable().optional(),
  unitNumber: z.string().trim().max(20).default(""),
  // F3 guided intake (tap answers, so providers can prepare the right parts and tools).
  intake: z.object({
    symptoms: z.array(z.string().max(40)).max(10).default([]),
    canMove: z.boolean().nullable().default(null), loaded: z.boolean().nullable().default(null), safeSpot: z.boolean().nullable().default(null),
  }).default({ symptoms: [], canMove: null, loaded: null, safeSpot: null }),
  // F9: where the phone is when posting (GPS), to flag pins far away from the person (fake or competitor bookings).
  deviceLat: z.number().min(-90).max(90).optional(), deviceLng: z.number().min(-180).max(180).optional(),
});

customerRouter.post("/requests", postLimiter, h(async (req, res) => {
  const b = parse(newRequest, req.body);
  if (b.mode === "direct" && !b.providerId) throw bad("Pick a provider.");
  if (!isLiveService(b.service)) throw new HttpError(400, "Right now HeyBigTruck handles Repair, Towing and Tires.", "service_not_live");
  const bogus = b.intake.symptoms.filter((x) => !INTAKE_SYMPTOMS[b.service]?.includes(x));
  if (bogus.length) throw bad("Pick symptoms from the list.");
  const settings = await getSettings();
  // D6: free tier only (help switched off until the launch gates are met).
  if (!settings.request_help_enabled) throw new HttpError(403, "Request help isn't open in your area yet. We've noted your request and will text you when it opens.", "help_off");
  // S10: a very high risk score (enforce mode) stops NEW requests only; anything under way continues.
  if (await enforced((await userRisk([req.user!.id])).get(req.user!.id), "block"))
    throw new HttpError(403, "Your account is under review by HeyBigTruck. Call support if you're stuck on the road.", "risk_block");
  // F9: brand-new accounts with no finished job can hold only a few active requests (stops one fake account flooding providers).
  const acct = await one<{ n: number; fresh: boolean }>(`SELECT
      (SELECT count(*) FROM requests WHERE customer_id=$1 AND status IN ('open','accepted','on_the_way','in_progress'))::int AS n,
      (SELECT u.created_at > now() - interval '7 days' AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.customer_id=u.id AND r.status='done') FROM users u WHERE u.id=$1) AS fresh,
      (SELECT count(*) FROM requests WHERE customer_id=$1 AND cancelled_late AND cancelled_at > now() - interval '30 days')::int AS late`, [req.user!.id]);
  // S6: repeated cancels after a provider was already driving over -> one active request at a time for 30 days.
  const lateLimited = ((acct as any)?.late ?? 0) >= settings.late_cancel_limit;
  const cap = lateLimited ? 1 : acct?.fresh ? settings.new_account_max_active : 5;
  if ((acct?.n ?? 0) >= cap) throw new HttpError(429, lateLimited
    ? "You cancelled several jobs after the provider was on the way, so you can have 1 active request at a time for now."
    : acct?.fresh
    ? `New accounts can have ${cap} active request${cap === 1 ? "" : "s"} at a time. Finish or cancel one first.`
    : "You already have 5 active requests. Finish or cancel one first.", "active_limit");
  let locationFlag = "no_gps";
  if (b.deviceLat != null && b.deviceLng != null) {
    const d = miles(b.deviceLat, b.deviceLng, b.lat, b.lng);
    locationFlag = d > settings.location_mismatch_miles ? `mismatch:${Math.round(d)}` : "";
  }
  if (b.photos.length) {
    const mine = await one<{ n: number }>("SELECT count(*) n FROM files WHERE id = ANY($1) AND owner_id=$2", [b.photos, req.user!.id]);
    if (mine?.n !== b.photos.length) throw forbidden("You can only attach your own photos.");
  }
  if (b.customerTruckId && !(await one("SELECT 1 FROM customer_trucks WHERE id=$1 AND user_id=$2", [b.customerTruckId, req.user!.id])))
    throw forbidden("Pick one of your own trucks.");
  if (b.mode === "direct") {
    const p = await one(`SELECT 1 FROM providers WHERE id=$1 AND status='approved'${settings.pilot_free_plans ? "" : " AND subscription IN ('trial','active')"}`, [b.providerId]);
    if (!p) throw bad("That provider isn't taking requests right now.");
  }
  const out = await tx(async (c) => {
    const r = await c.query(`INSERT INTO requests(customer_id,mode,target_provider_id,service,truck_type,truck_details,description,urgency,lat,lng,address,photos,expires_at,
          intake,device_lat,device_lng,location_flag,customer_truck_id,unit_number)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [req.user!.id, b.mode, b.mode === "direct" ? b.providerId : null, b.service, b.truckType, b.truckDetails, b.description, b.urgency, b.lat, b.lng, b.address, b.photos, expiresFor(b.urgency),
       b.intake, b.deviceLat ?? null, b.deviceLng ?? null, locationFlag, b.customerTruckId ?? null, b.unitNumber]);
    const row = r.rows[0];
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'open',$2,$3)", [row.id, req.user!.id, b.mode === "direct" ? "Sent to one provider" : "Sent to nearby providers"]);
    const offers = await createOffers(c, row);
    return { row, offers };
  });
  alertProviders(out.row.id, out.offers);
  if (locationFlag.startsWith("mismatch")) toAdmins("flag", { requestId: out.row.id });
  if (locationFlag) await addFlag(locationFlag === "no_gps" ? "no_gps" : "location_mismatch", { requestId: out.row.id, userId: req.user!.id,
    detail: locationFlag === "no_gps" ? "No phone location" : "Pin " + locationFlag.replace("mismatch:", "") + " mi from phone" });
  // Counted once per account, not once per request.
  if (acct?.fresh && !(await one("SELECT 1 FROM risk_flags WHERE kind='new_account' AND user_id=$1", [req.user!.id]))) await addFlag("new_account", { requestId: out.row.id, userId: req.user!.id });
  res.status(201).json({ id: out.row.id, providersAlerted: out.offers.length, locationFlag });
}));

customerRouter.get("/requests", h(async (req, res) => {
  res.json(await q(`SELECT r.id, r.mode, r.service, r.truck_type, r.urgency, r.status, r.created_at, r.expires_at, r.address,
        p.name AS provider_name, tp.name AS target_provider_name,
        (SELECT count(*) FROM request_offers o WHERE o.request_id=r.id AND o.notify_at<=now())::int AS providers_alerted,
        EXISTS(SELECT 1 FROM reviews v WHERE v.request_id=r.id) AS reviewed
      FROM requests r LEFT JOIN providers p ON p.id=r.accepted_provider_id LEFT JOIN providers tp ON tp.id=r.target_provider_id
     WHERE r.customer_id=$1 ORDER BY r.created_at DESC LIMIT 100`, [req.user!.id]));
}));

customerRouter.get("/requests/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const row = await one(`SELECT r.*, EXISTS(SELECT 1 FROM reviews v WHERE v.request_id=r.id) AS reviewed FROM requests r WHERE r.id=$1 AND r.customer_id=$2`, [id, req.user!.id]);
  if (!row) throw notFound("Request not found.");
  // Live location is only shared while the provider is on the way (F2), then dropped.
  const { track_lat, track_lng, track_at, eta_minutes, device_lat: _dl, device_lng: _dg, location_flag: _lf, ...r } = row;
  const tracking = r.status === "on_the_way" && track_lat != null ? { lat: track_lat, lng: track_lng, at: track_at, eta_minutes } : null;
  const events = await q("SELECT status, note, created_at FROM request_events WHERE request_id=$1 ORDER BY created_at", [id]);
  let provider = null;
  if (r.accepted_provider_id) {
    provider = await one(`SELECT p.id, p.name, p.business_type, p.lat, p.lng, p.city, p.state,
        (SELECT u.phone FROM users u WHERE u.provider_id=p.id AND u.provider_role='owner' ORDER BY u.id LIMIT 1) AS phone
      FROM providers p WHERE p.id=$1`, [r.accepted_provider_id]);
  }
  const target = r.target_provider_id ? await one("SELECT id, name FROM providers WHERE id=$1", [r.target_provider_id]) : null;
  const alerted = await one<{ n: number }>("SELECT count(*)::int n FROM request_offers WHERE request_id=$1 AND notify_at<=now()", [id]);
  const quote = await one("SELECT * FROM quotes WHERE request_id=$1 AND status IN ('sent','paid') ORDER BY created_at DESC LIMIT 1", [id]);
  const payment = await one("SELECT id, total_cents, discount_cents, card_brand, card_last4, simulated, status, created_at FROM payments WHERE request_id=$1", [id]);
  // F6: what showed up (arrival photo) next to the verified truck it was declared as.
  const arrivalAsset = r.arrival_asset_id ? await one(`SELECT a.id, a.title, a.year, a.make, a.model, a.status,
      (SELECT ph.file_id FROM asset_photos ph WHERE ph.asset_id=a.id AND ph.shot IN ('front','side','equipment') ORDER BY ph.id LIMIT 1) AS photo_id
      FROM assets a WHERE a.id=$1`, [r.arrival_asset_id]) : null;
  const firstQuote = await one("SELECT quote_cents FROM quotes WHERE request_id=$1 ORDER BY created_at, id LIMIT 1", [id]);
  const arrivalFar = r.arrival_miles != null && Number(r.arrival_miles) > (await getSettings()).arrival_max_miles;
  const myReport = await one("SELECT detail, status, created_at FROM risk_flags WHERE kind='customer_report' AND request_id=$1 LIMIT 1", [id]);
  const favorite = r.accepted_provider_id ? !!(await one("SELECT 1 FROM favorites WHERE customer_id=$1 AND provider_id=$2", [req.user!.id, r.accepted_provider_id])) : false;
  const trust = r.accepted_provider_id ? (await trustFor([r.accepted_provider_id])).get(r.accepted_provider_id) ?? null : null;
  res.json({ ...r, events, provider: provider && { ...provider, trust }, target_provider: target, providers_alerted: alerted?.n ?? 0, quote, payment, tracking, arrival_asset: arrivalAsset, favorite, my_report: myReport,
    first_quote_cents: firstQuote?.quote_cents ?? null, arrival_far: arrivalFar });
}));

export const CANCEL_REASONS = ["Fixed it myself", "Found help another way", "Provider is taking too long", "Price too high", "Booked by mistake", "Other"] as const;
customerRouter.post("/requests/:id/cancel", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { reason } = parse(z.object({ reason: z.enum(CANCEL_REASONS).optional() }), req.body ?? {});
  const cur = await one("SELECT status FROM requests WHERE id=$1 AND customer_id=$2", [id, req.user!.id]);
  if (!cur) throw conflict("This request can't be cancelled now. If you already paid, contact HeyBigTruck support.");
  // S6: once the provider is driving over, the customer says why (fair to providers who spend fuel and time). Server time decides.
  const late = cur.status === "on_the_way";
  if (late && !reason) throw new HttpError(400, "Tell the provider why you're cancelling.", "reason_required");
  const r = await one(`UPDATE requests SET status='cancelled', cancel_reason=$3, cancelled_late=$4, cancelled_at=now() WHERE id=$1 AND customer_id=$2 AND status IN ('open','accepted','on_the_way')
      AND NOT EXISTS (SELECT 1 FROM payments pm WHERE pm.request_id=requests.id) RETURNING id, accepted_provider_id`, [id, req.user!.id, reason ?? "", late]);
  if (!r) throw conflict("This request can't be cancelled now. If you already paid, contact HeyBigTruck support.");
  const s = await getSettings();
  if (late) {
    await addFlag("late_cancel", { requestId: id, userId: req.user!.id, detail: reason });
    if (s.trip_fee_enabled) await q("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'trip_fee',$2,$3)",
      [id, req.user!.id, "Trip fee $" + (s.trip_fee_cents / 100).toFixed(2) + " applies (cancelled after the provider was on the way)"]);
  }
  await q("UPDATE quotes SET status='declined', decided_at=now() WHERE request_id=$1 AND status='sent'", [id]);
  await q("UPDATE request_offers SET status='expired' WHERE request_id=$1 AND status='pending'", [id]);
  await q("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'cancelled',$2,$3)", [id, req.user!.id, reason ? "Cancelled by customer: " + reason : "Cancelled by customer"]);
  if (r.accepted_provider_id) toProvider(r.accepted_provider_id, "request", { requestId: id });
  toAdmins("request", { requestId: id });
  res.json({ ok: true });
}));

/** Turn a direct request that wasn't accepted (or has expired) into a quick request for all nearby providers. */
customerRouter.post("/requests/:id/broadcast", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const out = await tx(async (c) => {
    const r = await c.query(`UPDATE requests SET mode='quick', status='open', expires_at=now() + CASE WHEN urgency='urgent' THEN interval '10 minutes' ELSE interval '24 hours' END
        WHERE id=$1 AND customer_id=$2 AND mode='direct' AND status IN ('open','expired') RETURNING *`, [id, req.user!.id]);
    if (!r.rowCount) throw conflict("This request can't be sent to everyone now.");
    const row = r.rows[0];
    await c.query("DELETE FROM request_offers WHERE request_id=$1", [id]);
    await c.query("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'open',$2,'Sent to all nearby providers')", [id, req.user!.id]);
    return { row, offers: await createOffers(c, row) };
  });
  alertProviders(id, out.offers);
  res.json({ ok: true, providersAlerted: out.offers.length });
}));

/**
 * Approve the provider's quote and pay by card in the app (V3). The amount charged is the server's snapshot, never a client value.
 * Demo: the card payment is simulated and no card data is collected. Live: refused until Stripe is connected.
 */
customerRouter.post("/requests/:id/quotes/:qid/pay", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const qid = parse(z.coerce.number().int().positive(), req.params.qid);
  const b = parse(z.object({ expectedTotalCents: z.number().int().min(0) }), req.body);
  await payQuote({ requestId: id, quoteId: qid, customerId: req.user!.id, actorId: req.user!.id, expectedTotalCents: b.expectedTotalCents });
  res.json({ ok: true });
}));

/** S7: the customer can report a problem with the provider (price pressure, no-show, wrong truck, safety). Goes to admin; nothing automatic. */
export const REPORT_TOPICS = ["Price raised after arrival", "Pressured to pay outside the app", "Didn't show up", "Different truck or company", "Safety concern", "Other"] as const;
customerRouter.post("/requests/:id/report", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ topic: z.enum(REPORT_TOPICS), details: z.string().trim().max(800).default("") }), req.body);
  const r = await one("SELECT accepted_provider_id FROM requests WHERE id=$1 AND customer_id=$2", [id, req.user!.id]);
  if (!r?.accepted_provider_id) throw notFound("You can report a provider once one has accepted.");
  const added = await addFlag("customer_report", { requestId: id, providerId: r.accepted_provider_id, detail: b.details ? b.topic + ": " + b.details : b.topic });
  if (!added) throw conflict("You already reported this job. HeyBigTruck support will follow up.");
  await q("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'reported',$2,$3)", [id, req.user!.id, "Customer reported: " + b.topic]);
  await audit(req.user!.id, "customer.report", "request:" + id, { topic: b.topic });
  res.status(201).json({ ok: true });
}));

customerRouter.post("/requests/:id/quotes/:qid/decline", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const qid = parse(z.coerce.number().int().positive(), req.params.qid);
  const r = await one(`UPDATE quotes qt SET status='declined', decided_at=now() FROM requests r
      WHERE qt.id=$1 AND qt.request_id=$2 AND r.id=qt.request_id AND r.customer_id=$3 AND qt.status='sent' RETURNING qt.provider_id`, [qid, id, req.user!.id]);
  if (!r) throw notFound("Quote not found.");
  await q("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'quote_declined',$2,'Customer asked for a new quote')", [id, req.user!.id]);
  toProvider(r.provider_id, "request", { requestId: id });
  res.json({ ok: true });
}));

customerRouter.post("/requests/:id/review", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const s = z.number().int().min(1).max(5);
  const b = parse(z.object({ speed: s, price: s, quality: s, communication: s, truck_condition: s, honesty: s, body: z.string().trim().max(1500).default("") }), req.body);
  const r = await one("SELECT * FROM requests WHERE id=$1 AND customer_id=$2", [id, req.user!.id]);
  if (!r) throw notFound("Request not found.");
  if (r.status !== "done" || !r.accepted_provider_id) throw bad("You can review a provider once the job is done.");
  const ins = await one(`INSERT INTO reviews(request_id,customer_id,provider_id,speed,price,quality,communication,truck_condition,honesty,body)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (request_id) DO NOTHING RETURNING id`,
    [id, req.user!.id, r.accepted_provider_id, b.speed, b.price, b.quality, b.communication, b.truck_condition, b.honesty, b.body]);
  if (!ins) throw conflict("You already reviewed this job.");
  toProvider(r.accepted_provider_id, "review", { requestId: id });
  res.status(201).json({ ok: true });
}));

customerRouter.patch("/me", h(async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), company: z.string().trim().max(80).default(""),
    dispatcherName: z.string().trim().max(80).optional(), dispatcherContact: z.string().trim().max(120).optional() }), req.body);
  await q("UPDATE users SET name=$1, company=$2, dispatcher_name=COALESCE($4,dispatcher_name), dispatcher_contact=COALESCE($5,dispatcher_contact) WHERE id=$3",
    [b.name, b.company, req.user!.id, b.dispatcherName ?? null, b.dispatcherContact ?? null]);
  toUser(req.user!.id, "me", {});
  res.json({ ok: true });
}));

/** L4: a copy of my data (what we hold about this customer), as a download. */
customerRouter.get("/my-data", h(async (req, res) => {
  const id = req.user!.id;
  const [profile, trucks, requests, payments] = await Promise.all([
    one(`SELECT name, phone, email, company, zip, language, fleet_size, repair_spend, dispatcher_name, dispatcher_contact, data_consent_at, sms_consent_at, created_at
      FROM users WHERE id=$1`, [id]),
    q("SELECT nickname, truck_type, year, make, model, vin, miles_per_year, created_at FROM customer_trucks WHERE user_id=$1 ORDER BY id", [id]),
    q(`SELECT id, service, truck_type, truck_details, unit_number, description, urgency, status, lat, lng, address, device_lat, device_lng, created_at, completed_at
      FROM requests WHERE customer_id=$1 ORDER BY id`, [id]),
    q("SELECT request_id, total_cents, card_brand, card_last4, payer_name, created_at FROM payments WHERE customer_id=$1 ORDER BY id", [id]),
  ]);
  await audit(id, "privacy.export", `user:${id}`);
  res.setHeader("Content-Disposition", 'attachment; filename="heybigtruck-my-data.json"');
  res.json({ exported_at: new Date().toISOString(), profile, trucks, requests, payments,
    note: "Chat messages and photos for each job are in the app. Ask support for a full copy." });
}));

/** L4: delete my account. Jobs under way must be finished or cancelled first. */
customerRouter.delete("/me", h(async (req, res) => {
  const { confirm } = parse(z.object({ confirm: z.literal("DELETE") }), req.body ?? {});
  void confirm;
  const busy = await one("SELECT 1 FROM requests WHERE customer_id=$1 AND status IN ('open','accepted','on_the_way','in_progress') LIMIT 1", [req.user!.id]);
  if (busy) throw conflict("Finish or cancel your active requests first, then delete your account.");
  await deleteCustomer(req.user!.id, req.user!.id);
  await audit(req.user!.id, "privacy.delete_account", `user:${req.user!.id}`);
  res.clearCookie("hbt_sid", { path: "/" });
  res.json({ ok: true });
}));

/** F6: "Does the truck that arrived match the profile?" One answer per job. "No" goes straight to the admin review queue. */
customerRouter.post("/requests/:id/arrival-check", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ match: z.boolean(), note: z.string().trim().max(500).default("") }), req.body);
  if (!b.match && b.note.length < 3) throw bad("Tell us what didn't match.");
  const r = await one(`UPDATE requests SET customer_match=$3, customer_match_note=$4 WHERE id=$1 AND customer_id=$2 AND arrived_at IS NOT NULL AND customer_match IS NULL
      RETURNING accepted_provider_id`, [id, req.user!.id, b.match, b.note]);
  if (!r) throw conflict("This check isn't open.");
  await q("INSERT INTO request_events(request_id,status,actor_id,note) VALUES ($1,'arrival_check',$2,$3)", [id, req.user!.id, b.match ? "Customer: truck matches the profile" : `Customer: truck does NOT match (${b.note})`]);
  await audit(req.user!.id, b.match ? "arrival.match" : "arrival.mismatch", `request:${id}`, { note: b.note });
  toProvider(r.accepted_provider_id, "request", { requestId: id });
  if (!b.match) toAdmins("flag", { requestId: id });
  res.json({ ok: true });
}));

/* ----- F8: book again, my providers, receipts ----- */
customerRouter.get("/providers", h(async (req, res) => {
  const rows = await q(`SELECT p.id, p.name, p.business_type, p.city, p.state, p.categories, p.status,
        EXISTS(SELECT 1 FROM favorites f WHERE f.customer_id=$1 AND f.provider_id=p.id) AS favorite,
        (SELECT count(*) FROM requests r WHERE r.customer_id=$1 AND r.accepted_provider_id=p.id AND r.status='done')::int AS jobs_with_me,
        (SELECT max(r.completed_at) FROM requests r WHERE r.customer_id=$1 AND r.accepted_provider_id=p.id) AS last_job_at,
        (SELECT r.service FROM requests r WHERE r.customer_id=$1 AND r.accepted_provider_id=p.id ORDER BY r.created_at DESC LIMIT 1) AS last_service,
        (SELECT r.truck_type FROM requests r WHERE r.customer_id=$1 AND r.accepted_provider_id=p.id ORDER BY r.created_at DESC LIMIT 1) AS last_truck_type,
        (SELECT r.truck_details FROM requests r WHERE r.customer_id=$1 AND r.accepted_provider_id=p.id ORDER BY r.created_at DESC LIMIT 1) AS last_truck_details
      FROM providers p
     WHERE p.id IN (SELECT provider_id FROM favorites WHERE customer_id=$1 UNION SELECT accepted_provider_id FROM requests WHERE customer_id=$1 AND status='done')
     ORDER BY favorite DESC, last_job_at DESC NULLS LAST LIMIT 50`, [req.user!.id]);
  const trust = await trustFor(rows.map((r) => r.id));
  res.json(rows.map((r) => ({ ...r, trust: trust.get(r.id) ?? null, bookable: r.status === "approved" })));
}));

customerRouter.post("/favorites/:pid", h(async (req, res) => {
  const pid = parse(z.coerce.number().int().positive(), req.params.pid);
  if (!(await one("SELECT 1 FROM providers WHERE id=$1 AND status='approved'", [pid]))) throw notFound("Provider not found.");
  await q("INSERT INTO favorites(customer_id,provider_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [req.user!.id, pid]);
  res.json({ ok: true });
}));
customerRouter.delete("/favorites/:pid", h(async (req, res) => {
  const pid = parse(z.coerce.number().int().positive(), req.params.pid);
  await q("DELETE FROM favorites WHERE customer_id=$1 AND provider_id=$2", [req.user!.id, pid]);
  res.json({ ok: true });
}));

/** Receipt for a job paid in the app (the record that only exists when you pay in the app). */
customerRouter.get("/requests/:id/receipt", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const r = await one(`SELECT r.id, r.service, r.truck_type, r.truck_details, r.unit_number, r.address, r.created_at, r.completed_at, r.status, r.prep_items,
        p.name AS provider_name, p.city AS provider_city, p.state AS provider_state, u.name AS customer_name, u.company AS customer_company
      FROM requests r JOIN users u ON u.id=r.customer_id LEFT JOIN providers p ON p.id=r.accepted_provider_id WHERE r.id=$1 AND r.customer_id=$2`, [id, req.user!.id]);
  if (!r) throw notFound("Request not found.");
  const payment = await one("SELECT id, total_cents, discount_cents, card_brand, card_last4, simulated, created_at, quote_id, payer_name, (pay_link_id IS NOT NULL) AS paid_by_link FROM payments WHERE request_id=$1", [id]);
  if (!payment) throw notFound("No in-app payment for this job, so there's no receipt.");
  // Batch 1 fleet field: first quote vs. what was paid, so a fleet can see price changes at a glance.
  const first = await one("SELECT quote_cents, total_cents FROM quotes WHERE request_id=$1 ORDER BY created_at, id LIMIT 1", [id]);
  const quote = await one("SELECT quote_cents, markup_percent, markup_cents, fee_cents, discount_cents, discounts, total_cents, note FROM quotes WHERE id=$1", [payment.quote_id]);
  res.json({ ...r, payment, quote, first_quote_total_cents: first?.total_cents ?? null, receipt_no: `HBT-${String(payment.id).padStart(6, "0")}` });
}));
