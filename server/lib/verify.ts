import crypto from "node:crypto";
import { q } from "../db.ts";
import { toAdmins, toProvider } from "./realtime.ts";

/** Rough drive time: straight-line miles × 1.3 for roads, at 40 mph average, plus 2 minutes to park. */
export const etaMinutes = (straightMiles: number) => Math.max(1, Math.round((straightMiles * 1.3 / 40) * 60 + 2));

/** One-time code the provider writes on paper (or shows on a screen) in the plate photo, so an old photo can't pass as new. */
export const newCaptureCode = () => "HBT-" + String(crypto.randomInt(0, 10000)).padStart(4, "0");
export const CAPTURE_MINUTES = 15;

/**
 * Re-checks (F5): verified trucks and equipment expire after RECHECK_DAYS and must be photographed again;
 * business documents expire when the insurance date passes. Runs every hour.
 */
export async function sweepVerification() {
  const assets = await q<{ provider_id: number }>(`UPDATE assets SET status='expired', admin_note='Time for a fresh check: take new photos and resubmit.'
      WHERE status='approved' AND expires_at <= now() RETURNING provider_id`);
  const docs = await q<{ id: number }>(`UPDATE providers SET docs_status='expired', docs_note='Insurance date has passed. Upload your current policy.'
      WHERE docs_status='approved' AND insurance_expires_at IS NOT NULL AND insurance_expires_at < current_date RETURNING id`);
  for (const p of new Set([...assets.map((a) => a.provider_id), ...docs.map((d) => d.id)])) toProvider(p, "business", {});
  if (assets.length || docs.length) toAdmins("verification", {});
  return { assets: assets.length, docs: docs.length };
}

export function startVerificationSweeper() {
  const t = setInterval(() => {
    sweepVerification().catch((e) => console.error("verify sweep", e));
    import("./risk.ts").then((m) => m.releaseOverdueHolds()).catch((e) => console.error("hold sweep", e));
  }, 3600_000);
  t.unref?.();
}
