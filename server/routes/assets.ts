import { Router } from "express";
import { z } from "zod";
import { one, q, tx } from "../db.ts";
import { bad, conflict, forbidden, h, notFound, parse } from "../lib/http.ts";
import { audit, requireProviderRole } from "../lib/auth.ts";
import { toAdmins } from "../lib/realtime.ts";
import { CAPTURE_MINUTES, newCaptureCode } from "../lib/verify.ts";
import { ASSET_KINDS, REQUIRED_SHOTS, ROADWORTHY_CHECKS, SERVICE_IDS, SHOT_LABEL } from "../../shared/constants.ts";

/**
 * F5 truthful providers: every truck, piece of equipment or service a business declares is checked on its own.
 * Proof photos are taken live in the app (camera), within a 15-minute capture window, with GPS and a one-time code
 * in the plate shot. Reused photos (same file content) are refused. HeyBigTruck staff approve each item.
 */
export const assetRouter = Router();
const pid = (req: any): number => req.user.provider_id;

assetRouter.get("/", h(async (req, res) => {
  const rows = await q(`SELECT a.*, COALESCE((SELECT json_agg(json_build_object('id',ph.id,'file_id',ph.file_id,'shot',ph.shot,'captured_at',ph.captured_at,'duplicate',ph.duplicate_of IS NOT NULL) ORDER BY ph.id)
      FROM asset_photos ph WHERE ph.asset_id=a.id), '[]') AS photos FROM assets a WHERE a.provider_id=$1 ORDER BY a.created_at`, [pid(req)]);
  res.json(rows);
}));

const assetBody = z.object({
  kind: z.enum(ASSET_KINDS),
  title: z.string().trim().min(2).max(80),
  year: z.number().int().min(1960).max(new Date().getFullYear() + 1).nullable().default(null),
  make: z.string().trim().max(40).default(""), model: z.string().trim().max(40).default(""),
  plate: z.string().trim().toUpperCase().max(12).default(""),
  vin: z.string().trim().toUpperCase().max(17).default(""),
  services: z.array(z.enum(SERVICE_IDS)).max(6).default([]),
  checklist: z.record(z.string(), z.union([z.boolean(), z.string().max(10)])).default({}),
});

assetRouter.post("/", requireProviderRole("owner"), h(async (req, res) => {
  const b = parse(assetBody, req.body);
  const n = await one<{ n: number }>("SELECT count(*)::int n FROM assets WHERE provider_id=$1", [pid(req)]);
  if ((n?.n ?? 0) >= 50) throw bad("You can list up to 50 items.");
  const a = await one(`INSERT INTO assets(provider_id,kind,title,year,make,model,plate,vin,services,checklist) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [pid(req), b.kind, b.title, b.year, b.make, b.model, b.plate, b.vin, b.services, b.checklist]);
  res.status(201).json(a);
}));

/** Editing sends an item back to draft. An approved item can't be edited (it would keep its badge); retire it and add a new one. */
assetRouter.put("/:id", requireProviderRole("owner"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(assetBody, req.body);
  const a = await one(`UPDATE assets SET kind=$3,title=$4,year=$5,make=$6,model=$7,plate=$8,vin=$9,services=$10,checklist=$11,status='draft'
      WHERE id=$1 AND provider_id=$2 AND status IN ('draft','rejected','expired') RETURNING id`,
    [id, pid(req), b.kind, b.title, b.year, b.make, b.model, b.plate, b.vin, b.services, b.checklist]);
  if (!a) throw conflict("Only drafts, rejected or expired items can be edited.");
  res.json({ ok: true });
}));

assetRouter.delete("/:id", requireProviderRole("owner"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const a = await one("DELETE FROM assets WHERE id=$1 AND provider_id=$2 RETURNING id, title", [id, pid(req)]);
  if (!a) throw notFound("Item not found.");
  await audit(req.user!.id, "asset.retire", `asset:${id}`, { title: a.title });
  res.json({ ok: true });
}));

/** Start a live capture session: a one-time code valid for 15 minutes. */
assetRouter.post("/capture-code", requireProviderRole("owner", "dispatcher", "technician"), h(async (req, res) => {
  const code = newCaptureCode();
  const r = await one(`INSERT INTO capture_challenges(provider_id,code,expires_at) VALUES ($1,$2, now() + make_interval(mins => $3)) RETURNING code, expires_at`,
    [pid(req), code, CAPTURE_MINUTES]);
  res.status(201).json(r);
}));

assetRouter.post("/:id/photos", requireProviderRole("owner", "dispatcher", "technician"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({
    fileId: z.number().int().positive(), shot: z.enum(Object.keys(SHOT_LABEL) as [string, ...string[]]), code: z.string().trim().toUpperCase().max(12),
    lat: z.number().min(-90).max(90).nullable().default(null), lng: z.number().min(-180).max(180).nullable().default(null),
  }), req.body);
  const out = await tx(async (c) => {
    const a = (await c.query("SELECT id, status FROM assets WHERE id=$1 AND provider_id=$2 FOR UPDATE", [id, pid(req)])).rows[0];
    if (!a) throw notFound("Item not found.");
    if (!["draft", "rejected", "expired"].includes(a.status)) throw conflict("This item is already submitted. Wait for the review.");
    const ch = (await c.query("SELECT id, created_at FROM capture_challenges WHERE provider_id=$1 AND code=$2 AND expires_at>now() AND used_at IS NULL ORDER BY id DESC LIMIT 1", [pid(req), b.code])).rows[0];
    if (!ch) throw bad("This capture code expired or isn't yours. Start a new capture.");
    const f = (await c.query(`SELECT f.id, f.mime, f.sha256, f.created_at FROM files f JOIN users u ON u.id=f.owner_id WHERE f.id=$1 AND u.provider_id=$2`, [b.fileId, pid(req)])).rows[0];
    if (!f) throw forbidden("You can only use photos your team took.");
    if (!f.mime.startsWith("image/")) throw bad("Proof must be a photo.");
    // "Live" means taken during this capture window, not an old photo uploaded earlier.
    if (new Date(f.created_at) < new Date(ch.created_at)) throw bad("This photo was uploaded before the capture started. Take a new one now.");
    // Same picture used before (by anyone, anywhere)? Refuse it.
    const dup = f.sha256 ? (await c.query(`SELECT ph.id, a2.provider_id FROM asset_photos ph JOIN files f2 ON f2.id=ph.file_id JOIN assets a2 ON a2.id=ph.asset_id
        WHERE f2.sha256=$1 AND ph.file_id<>$2 LIMIT 1`, [f.sha256, f.id])).rows[0] : null;
    const sameFile = (await c.query("SELECT 1 FROM asset_photos WHERE file_id=$1", [f.id])).rowCount;
    if (dup || sameFile) {
      await audit(req.user!.id, "asset.duplicate_photo", `asset:${id}`, { fileId: f.id, otherProvider: dup && dup.provider_id !== pid(req) });
      throw bad(dup && dup.provider_id !== pid(req) ? "This photo is already used by another business. Take your own photo." : "This photo is already used. Take a new one.");
    }
    const ph = await c.query(`INSERT INTO asset_photos(asset_id,file_id,shot,challenge_code,lat,lng) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [id, f.id, b.shot, b.code, b.lat, b.lng]);
    return ph.rows[0];
  });
  res.status(201).json(out);
}));

assetRouter.delete("/:id/photos/:photoId", requireProviderRole("owner"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const photoId = parse(z.coerce.number().int().positive(), req.params.photoId);
  const r = await one(`DELETE FROM asset_photos ph USING assets a WHERE ph.id=$1 AND ph.asset_id=a.id AND a.id=$2 AND a.provider_id=$3 AND a.status IN ('draft','rejected','expired') RETURNING ph.id`,
    [photoId, id, pid(req)]);
  if (!r) throw notFound("Photo not found.");
  res.json({ ok: true });
}));

/** What's still missing before an item can be sent for review. Shared by the screen and the submit check. */
export function missingFor(a: any, shots: string[]): string[] {
  const miss: string[] = [];
  for (const s of REQUIRED_SHOTS[a.kind] ?? []) if (!shots.includes(s)) miss.push(`Photo: ${SHOT_LABEL[s]}`);
  if (a.kind === "truck") {
    if (!a.plate) miss.push("License plate number");
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(a.vin ?? "")) miss.push("17-character VIN");
    if (!a.year) miss.push("Year");
    for (const c of ROADWORTHY_CHECKS) if (a.checklist?.[c.id] !== true) miss.push(`Checklist: ${c.label}`);
    const d = a.checklist?.inspection_date;
    if (!d || typeof d !== "string" || Date.now() - new Date(d).getTime() > 365 * 864e5 || new Date(d).getTime() > Date.now()) miss.push("Annual inspection date within the last 12 months");
  }
  return miss;
}

assetRouter.post("/:id/submit", requireProviderRole("owner"), h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const a = await one("SELECT * FROM assets WHERE id=$1 AND provider_id=$2", [id, pid(req)]);
  if (!a) throw notFound("Item not found.");
  if (!["draft", "rejected", "expired"].includes(a.status)) throw conflict("This item is already submitted or approved.");
  if (a.kind === "truck" && (a.vin || a.plate)) {
    // The same truck can't be listed by two businesses (a borrowed or invented truck).
    const clash = await one(`SELECT 1 FROM assets WHERE provider_id<>$1 AND kind='truck' AND status IN ('pending','approved')
        AND ((vin<>'' AND vin=$2) OR (plate<>'' AND plate=$3)) LIMIT 1`, [pid(req), a.vin, a.plate]);
    if (clash) {
      await audit(req.user!.id, "asset.vin_clash", `asset:${id}`, { vin: a.vin, plate: a.plate });
      toAdmins("verification", { assetId: id });
      throw bad("This VIN or plate is already listed by another business. Contact HeyBigTruck if this truck is yours.");
    }
  }
  const shots = (await q<{ shot: string; challenge_code: string }>("SELECT shot, challenge_code FROM asset_photos WHERE asset_id=$1", [id]));
  const miss = missingFor(a, shots.map((s) => s.shot));
  if (miss.length) throw bad(`Still needed: ${miss.join("; ")}.`);
  await q("UPDATE assets SET status='pending', submitted_at=now(), admin_note='' WHERE id=$1", [id]);
  await q("UPDATE capture_challenges SET used_at=now() WHERE provider_id=$1 AND code = ANY($2) AND used_at IS NULL", [pid(req), shots.map((s) => s.challenge_code)]);
  await audit(req.user!.id, "asset.submit", `asset:${id}`, { title: a.title });
  toAdmins("verification", { assetId: id });
  res.json({ ok: true });
}));
