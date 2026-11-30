import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { z } from "zod";
import { config } from "../config.ts";
import { one, q } from "../db.ts";
import { bad, forbidden, h, notFound, parse } from "../lib/http.ts";
import { requireUser } from "../lib/auth.ts";
import { requestRole, requireRole } from "../lib/access.ts";
import { sseHandler, toAdmins, toProvider, toUser } from "../lib/realtime.ts";
import { offAppFlag } from "../lib/offapp.ts";
import { addFlag } from "../lib/risk.ts";

export const sharedRouter = Router();

sharedRouter.get("/me", (req, res) => res.json({ user: req.user ?? null }));
sharedRouter.get("/events", requireUser, sseHandler);

/* ----- Messages: only the customer, the business that accepted, and admins ----- */
sharedRouter.get("/requests/:id/messages", requireUser, h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { role } = await requestRole(req.user!, id);
  requireRole(role, "customer", "provider", "admin");
  // Read receipts (F4): opening the chat marks the other side's messages as read. Staff reading doesn't count.
  if (role !== "admin") {
    const mine = role === "customer" ? "u.kind='customer'" : "u.kind='provider'";
    const r = await q(`UPDATE messages m SET read_at=now() FROM users u WHERE u.id=m.sender_id AND m.request_id=$1 AND m.read_at IS NULL AND NOT (${mine}) AND u.kind<>'admin' RETURNING m.id`, [id]);
    if (r.length) { const { req: rq } = await requestRole(req.user!, id); if (role === "customer" && rq.accepted_provider_id) toProvider(rq.accepted_provider_id, "message", { requestId: id }); else toUser(rq.customer_id, "message", { requestId: id }); }
  }
  res.json(await q(`SELECT m.id, m.body, m.photo_id, m.read_at, m.created_at, m.sender_id, u.name AS sender_name, u.kind AS sender_kind,
        (m.flag <> '') AS flagged, CASE WHEN $2 THEN m.flag END AS flag_reason
      FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.request_id=$1 ORDER BY m.created_at LIMIT 500`, [id, role === "admin"]));
}));

sharedRouter.post("/requests/:id/messages", requireUser, h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { body, photoId } = parse(z.object({ body: z.string().trim().max(2000).default(""), photoId: z.number().int().positive().optional() })
    .refine((v) => v.body.length > 0 || v.photoId, "Write a message or add a photo"), req.body);
  const { role, req: r } = await requestRole(req.user!, id);
  requireRole(role, "customer", "provider", "admin");
  if (["cancelled", "expired"].includes(r.status) && role !== "admin") throw bad("This request is closed.");
  if (!r.accepted_provider_id && role !== "admin") throw bad("You can message once a provider accepts.");
  if (photoId) {
    const f = await one("SELECT mime FROM files WHERE id=$1 AND owner_id=$2", [photoId, req.user!.id]);
    if (!f || !f.mime.startsWith("image/")) throw forbidden("You can only send your own photos.");
  }
  const flag = role === "admin" ? "" : offAppFlag(body);
  const m = await one("INSERT INTO messages(request_id,sender_id,body,photo_id,flag) VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at", [id, req.user!.id, body || null, photoId ?? null, flag]);
  if (flag) {
    toAdmins("flag", { requestId: id });
    // S10: one risk flag per kind per job and sender (a chatty job doesn't pile up points).
    const subject = role === "provider" ? { providerId: r.accepted_provider_id } : { userId: req.user!.id };
    const kind = flag.includes("look-alike") ? "lookalike_link" : flag === "outside link" ? "link" : "offapp_chat";
    await addFlag(kind, { requestId: id, ...subject, detail: flag });
    if (kind === "lookalike_link" && flag !== "look-alike HeyBigTruck link") await addFlag("offapp_chat", { requestId: id, ...subject, detail: flag });
  }
  toUser(r.customer_id, "message", { requestId: id });
  if (r.accepted_provider_id) toProvider(r.accepted_provider_id, "message", { requestId: id });
  toAdmins("message", { requestId: id });
  res.status(201).json({ ...m, flagged: !!flag });
}));

/** Conversation list for the signed-in person. */
sharedRouter.get("/threads", requireUser, h(async (req, res) => {
  const u = req.user!;
  const where = u.kind === "customer" ? "r.customer_id=$1" : u.kind === "provider" ? "r.accepted_provider_id=$1" : "true";
  const param = u.kind === "customer" ? u.id : u.kind === "provider" ? u.provider_id : 0;
  res.json(await q(`SELECT r.id, r.service, r.status, p.name AS provider_name, c.name AS customer_name, COALESCE(lm.body, '📷 Photo') AS last_body, lm.created_at AS last_at
      FROM requests r JOIN users c ON c.id=r.customer_id LEFT JOIN providers p ON p.id=r.accepted_provider_id
      JOIN LATERAL (SELECT body, created_at FROM messages WHERE request_id=r.id ORDER BY created_at DESC LIMIT 1) lm ON true
     WHERE ${where} AND ($1::int IS NOT NULL) ORDER BY lm.created_at DESC LIMIT 100`, [param]));
}));

/* ----- Files: images and PDFs only, 5 MB max, checked by content not just by name ----- */
fs.mkdirSync(config.uploadDir, { recursive: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });
function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

sharedRouter.post("/files", requireUser, upload.single("file"), h(async (req, res) => {
  if (!req.file) throw bad("Choose a file.");
  const mime = sniff(req.file.buffer);
  if (!mime) throw bad("Only JPG, PNG, WEBP images or PDF files are allowed.");
  const stored = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(config.uploadDir, stored), req.file.buffer);
  // Content hash (F5): the same picture can't be reused as "proof" for another truck or another business.
  const sha = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
  const f = await one("INSERT INTO files(owner_id,stored_name,mime,size,sha256) VALUES ($1,$2,$3,$4,$5) RETURNING id", [req.user!.id, stored, mime, req.file.size, sha]);
  res.status(201).json({ id: f.id, url: `/api/files/${f.id}`, mime });
}));

sharedRouter.get("/files/:id", h(async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const f = await one("SELECT f.*, u.provider_id AS owner_provider FROM files f JOIN users u ON u.id=f.owner_id WHERE f.id=$1", [id]);
  if (!f) throw notFound();
  const u = req.user;
  let ok = f.public || (u && (u.kind === "admin" || u.id === f.owner_id || (u.provider_id && u.provider_id === f.owner_provider)));
  if (!ok && u) {
    // Request photos: visible to providers alerted about (or holding) that request.
    const r = await one(`SELECT 1 FROM requests r WHERE $1 = ANY(r.photos) AND (r.accepted_provider_id=$2
        OR EXISTS(SELECT 1 FROM request_offers o WHERE o.request_id=r.id AND o.provider_id=$2 AND o.notify_at<=now()))`, [id, u.provider_id ?? -1]);
    ok = !!r;
  }
  if (!ok && u) {
    // Chat photos and arrival photos: visible to the two sides of that job.
    const r = await one(`SELECT 1 FROM requests r WHERE (r.arrival_photo=$1 OR EXISTS (SELECT 1 FROM messages m WHERE m.request_id=r.id AND m.photo_id=$1))
        AND (r.customer_id=$2 OR r.accepted_provider_id=$3)`, [id, u.id, u.provider_id ?? -1]);
    ok = !!r;
  }
  if (!ok) throw forbidden();
  res.set({ "Content-Type": f.mime, "Cache-Control": f.public ? "public, max-age=86400" : "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": f.mime === "application/pdf" ? "attachment" : "inline" });
  res.sendFile(path.resolve(config.uploadDir, f.stored_name));
}));
