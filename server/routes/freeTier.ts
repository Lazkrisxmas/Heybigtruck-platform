import { Router } from "express";
import { decodeVin, recallsFor } from "../lib/nhtsa.ts";
import { z } from "zod";
import { one, q } from "../db.ts";
import { bad, forbidden, h, notFound, parse } from "../lib/http.ts";
import { audit, requireAdminRole, requireKind } from "../lib/auth.ts";
import { toAdmins, toUser } from "../lib/realtime.ts";
import { TRUCK_TYPES } from "../../shared/constants.ts";
import { LAUNCH_GATES } from "../../shared/freeTier.ts";

/* D1-D6 free tier: customer tools and the admin launch-gate view. */
export const freeRouter = Router();
freeRouter.use(requireKind("customer"));

const id = (v: unknown) => parse(z.coerce.number().int().positive(), v);
async function ownTruck(truckId: number, userId: number) {
  const t = await one("SELECT * FROM customer_trucks WHERE id=$1", [truckId]);
  if (!t) throw notFound("Truck not found.");
  if (t.user_id !== userId) throw forbidden();
  return t;
}
async function ownFile(fileId: number | null | undefined, userId: number) {
  if (fileId == null) return;
  if (!(await one("SELECT 1 FROM files WHERE id=$1 AND owner_id=$2", [fileId, userId]))) throw forbidden("You can only attach your own files.");
}

/* ---- D4 profile + consent ---- */
freeRouter.get("/profile", h(async (req, res) => {
  const u = await one("SELECT zip, locale AS language, fleet_size, repair_spend, data_consent_at FROM users WHERE id=$1", [req.user!.id]);
  const s = await one("SELECT answer FROM wtp_survey WHERE user_id=$1", [req.user!.id]);
  res.json({ ...u, survey: s?.answer ?? null });
}));
freeRouter.put("/profile", h(async (req, res) => {
  const b = parse(z.object({
    zip: z.string().trim().regex(/^\d{5}$/, "Enter a 5-digit ZIP code."),
    language: z.enum(["en", "es"]),
    fleetSize: z.number().int().min(1).max(10000),
    repairSpend: z.enum(["under_1k", "1k_5k", "5k_20k", "over_20k"]),
    consent: z.literal(true, { message: "Please agree so we can save your details." }),
  }), req.body);
  await q(`UPDATE users SET zip=$1, locale=$2, fleet_size=$3, repair_spend=$4, data_consent_at=COALESCE(data_consent_at, now()) WHERE id=$5`,
    [b.zip, b.language, b.fleetSize, b.repairSpend, req.user!.id]);
  toUser(req.user!.id, "me", {});
  res.json({ ok: true });
}));

/* ---- D5 willingness-to-pay survey (one answer per customer, can be changed) ---- */
freeRouter.put("/survey", h(async (req, res) => {
  const b = parse(z.object({ answer: z.enum(["yes", "maybe", "no"]) }), req.body);
  await q(`INSERT INTO wtp_survey(user_id, answer) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET answer=$2, created_at=now()`, [req.user!.id, b.answer]);
  res.json({ ok: true });
}));

/* ---- D6 "Request help" tap while help is switched off ---- */
freeRouter.post("/signals/help-tap", h(async (req, res) => {
  const b = parse(z.object({ service: z.string().max(20).default("") }), req.body ?? {});
  const recent = await one("SELECT 1 FROM demand_signals WHERE user_id=$1 AND kind='help_tap' AND created_at > now() - interval '10 minutes'", [req.user!.id]);
  if (!recent) await q("INSERT INTO demand_signals(user_id, kind, service, zip) SELECT $1,'help_tap',$2,zip FROM users WHERE id=$1", [req.user!.id, b.service]);
  res.status(201).json({ ok: true });
}));

/* ---- D1 Truck File ---- */
const truckBody = z.object({
  nickname: z.string().trim().max(40).default(""),
  truckType: z.enum(TRUCK_TYPES),
  year: z.number().int().min(1950).max(2100).nullable().default(null),
  make: z.string().trim().max(40).default(""),
  model: z.string().trim().max(40).default(""),
  vin: z.string().trim().toUpperCase().refine((v) => v === "" || /^[A-HJ-NPR-Z0-9]{17}$/.test(v), "A VIN has 17 letters and numbers (no I, O or Q).").default(""),
  milesPerYear: z.number().int().min(0).max(400000).nullable().default(null),
  photoId: z.number().int().positive().nullable().default(null),
});
freeRouter.get("/trucks", h(async (req, res) => {
  res.json(await q(`SELECT t.*, (SELECT count(*) FROM truck_reminders r WHERE r.truck_id=t.id AND r.done_at IS NULL)::int AS open_reminders,
      (SELECT min(due_on) FROM truck_reminders r WHERE r.truck_id=t.id AND r.done_at IS NULL) AS next_due,
      (SELECT count(*) FROM requests rq WHERE rq.customer_id=t.user_id AND rq.truck_details ILIKE '%' || t.vin || '%' AND t.vin <> '')::int AS jobs
    FROM customer_trucks t WHERE t.user_id=$1 ORDER BY t.created_at`, [req.user!.id]));
}));
freeRouter.post("/trucks", h(async (req, res) => {
  const b = parse(truckBody, req.body);
  await ownFile(b.photoId, req.user!.id);
  const n = await one<{ n: number }>("SELECT count(*)::int n FROM customer_trucks WHERE user_id=$1", [req.user!.id]);
  if ((n?.n ?? 0) >= 200) throw bad("You can add up to 200 trucks. Contact us for a bigger fleet.");
  const t = await one(`INSERT INTO customer_trucks(user_id,nickname,truck_type,year,make,model,vin,miles_per_year,photo_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.user!.id, b.nickname, b.truckType, b.year, b.make, b.model, b.vin, b.milesPerYear, b.photoId]);
  res.status(201).json(t);
}));
freeRouter.get("/trucks/:id", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  const reminders = await q("SELECT * FROM truck_reminders WHERE truck_id=$1 ORDER BY done_at NULLS FIRST, due_on", [t.id]);
  res.json({ ...t, reminders });
}));
freeRouter.put("/trucks/:id", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  const b = parse(truckBody, req.body);
  await ownFile(b.photoId, req.user!.id);
  res.json(await one(`UPDATE customer_trucks SET nickname=$1,truck_type=$2,year=$3,make=$4,model=$5,vin=$6,miles_per_year=$7,photo_id=$8 WHERE id=$9 RETURNING *`,
    [b.nickname, b.truckType, b.year, b.make, b.model, b.vin, b.milesPerYear, b.photoId, t.id]));
}));
freeRouter.delete("/trucks/:id", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  await q("DELETE FROM customer_trucks WHERE id=$1", [t.id]);
  res.json({ ok: true });
}));
freeRouter.post("/trucks/:id/reminders", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  const b = parse(z.object({ title: z.string().trim().min(2).max(80), dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.") }), req.body);
  const open = await one<{ n: number }>("SELECT count(*)::int n FROM truck_reminders WHERE truck_id=$1 AND done_at IS NULL", [t.id]);
  if ((open?.n ?? 0) >= 50) throw bad("This truck already has 50 open reminders.");
  res.status(201).json(await one("INSERT INTO truck_reminders(truck_id,title,due_on) VALUES ($1,$2,$3) RETURNING *", [t.id, b.title, b.dueOn]));
}));
freeRouter.post("/trucks/:id/reminders/:rid/done", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  const r = await one("UPDATE truck_reminders SET done_at=now() WHERE id=$1 AND truck_id=$2 AND done_at IS NULL RETURNING *", [id(req.params.rid), t.id]);
  if (!r) throw notFound("Reminder not found.");
  res.json(r);
}));

/* ---- Batch 2: VIN decoder (Z1) and recall check (Z2), public NHTSA data, no login ---- */
freeRouter.get("/vin/:vin", h(async (req, res) => { res.json(await decodeVin(String(req.params.vin))); }));
freeRouter.post("/trucks/:id/decode-vin", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  if (!t.vin) throw bad("Add the VIN first.");
  const v = await decodeVin(t.vin);
  // Fill only empty fields: never overwrite what the owner typed.
  res.json(await one(`UPDATE customer_trucks SET vin_decoded=$2, year=COALESCE(year,$3), make=CASE WHEN make='' THEN $4 ELSE make END,
      model=CASE WHEN model='' THEN $5 ELSE model END WHERE id=$1 RETURNING *`, [t.id, JSON.stringify(v), v.year, v.make, v.model]));
}));
freeRouter.get("/trucks/:id/recalls", h(async (req, res) => {
  const t = await ownTruck(id(req.params.id), req.user!.id);
  if (!t.year || !t.make || !t.model) throw bad("Add the year, make and model (or decode the VIN) to check recalls.");
  res.json({ year: t.year, make: t.make, model: t.model, recalls: await recallsFor(t.year, t.make, t.model) });
}));

/* ---- D1 Tow Bill Check ---- */
freeRouter.get("/tow-bill-checks", h(async (req, res) => {
  res.json(await q("SELECT * FROM tow_bill_checks WHERE user_id=$1 ORDER BY created_at DESC", [req.user!.id]));
}));
freeRouter.post("/tow-bill-checks", h(async (req, res) => {
  const b = parse(z.object({
    fileId: z.number().int().positive().nullable().default(null),
    amount: z.number().min(1, "Enter the bill total.").max(100000),
    miles: z.number().int().min(0).max(2000).nullable().default(null),
    city: z.string().trim().max(80).default(""),
    notes: z.string().trim().max(1000).default(""),
  }), req.body);
  await ownFile(b.fileId, req.user!.id);
  const open = await one<{ n: number }>("SELECT count(*)::int n FROM tow_bill_checks WHERE user_id=$1 AND status='open'", [req.user!.id]);
  if ((open?.n ?? 0) >= 3) throw bad("You have 3 bills waiting for a check. We'll answer those first.");
  const c = await one(`INSERT INTO tow_bill_checks(user_id,file_id,amount_cents,miles,city,notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.user!.id, b.fileId, Math.round(b.amount * 100), b.miles, b.city, b.notes]);
  toAdmins("tow_bill", { id: c.id });
  res.status(201).json(c);
}));

/* ---------------------------- Admin ---------------------------- */
export const adminFreeRouter = Router();
adminFreeRouter.use(requireKind("admin"));

/** D5: progress against the launch gates. */
adminFreeRouter.get("/free-tier", h(async (_req, res) => {
  const m = await one(`SELECT
      (SELECT count(*) FROM customer_trucks)::int AS trucks,
      (SELECT count(DISTINCT user_id) FROM customer_trucks)::int AS truck_owners,
      (SELECT count(*) FROM users WHERE kind='customer' AND NOT is_demo)::int AS customers,
      (SELECT count(*) FROM users WHERE kind='customer' AND data_consent_at IS NOT NULL)::int AS profiles,
      (SELECT count(DISTINCT user_id) FROM (
          SELECT user_id, created_at FROM customer_trucks UNION ALL
          SELECT t.user_id, r.created_at FROM truck_reminders r JOIN customer_trucks t ON t.id=r.truck_id UNION ALL
          SELECT user_id, created_at FROM tow_bill_checks UNION ALL
          SELECT user_id, created_at FROM demand_signals) a WHERE a.created_at > now() - interval '30 days')::int AS active_30d,
      (SELECT count(*) FROM demand_signals WHERE kind='help_tap')::int AS help_taps,
      (SELECT count(*) FROM wtp_survey)::int AS survey_n,
      (SELECT count(*) FROM wtp_survey WHERE answer='yes')::int AS survey_yes,
      (SELECT count(*) FROM wtp_survey WHERE answer='maybe')::int AS survey_maybe,
      (SELECT count(*) FROM providers WHERE status='approved')::int AS providers,
      (SELECT count(*) FROM tow_bill_checks)::int AS bill_checks,
      (SELECT count(*) FROM tow_bill_checks WHERE status='open')::int AS bill_checks_open`);
  const byZip = await q(`SELECT zip, count(*)::int AS taps FROM demand_signals WHERE kind='help_tap' AND zip<>'' GROUP BY zip ORDER BY taps DESC LIMIT 10`);
  const byType = await q(`SELECT truck_type, count(*)::int AS n FROM customer_trucks GROUP BY truck_type ORDER BY n DESC`);
  res.json({ metrics: m, gates: LAUNCH_GATES, byZip, byType });
}));

adminFreeRouter.get("/tow-bill-checks", h(async (_req, res) => {
  res.json(await q(`SELECT c.*, u.name AS customer_name, u.phone, u.locale AS language, a.name AS answered_by_name FROM tow_bill_checks c
      JOIN users u ON u.id=c.user_id LEFT JOIN users a ON a.id=c.answered_by ORDER BY (c.status='open') DESC, c.created_at DESC LIMIT 200`));
}));
adminFreeRouter.post("/tow-bill-checks/:id/answer", requireAdminRole("support", "operations"), h(async (req, res) => {
  const b = parse(z.object({ verdict: z.enum(["looks_fair", "ask_questions", "looks_high"]), reply: z.string().trim().min(10, "Write a short answer (10+ characters).").max(2000) }), req.body);
  const c = await one(`UPDATE tow_bill_checks SET status='answered', verdict=$1, reply=$2, answered_by=$3, answered_at=now() WHERE id=$4 AND status='open' RETURNING *`,
    [b.verdict, b.reply, req.user!.id, id(req.params.id)]);
  if (!c) throw notFound("That bill check is already answered or doesn't exist.");
  await audit(req.user!.id, "tow_bill.answer", String(c.id), { verdict: b.verdict });
  toUser(c.user_id, "tow_bill", { id: c.id });
  res.json(c);
}));
