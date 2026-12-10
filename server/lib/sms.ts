import { config } from "../config.ts";
import { one, q } from "../db.ts";
import { getSettings } from "./settings.ts";
import { miles } from "./geo.ts";
import { sendText } from "./otp.ts";
import { SERVICES } from "../../shared/constants.ts";

/**
 * H17 job texts. Every text is written to sms_log. Demo: nothing is sent (simulated = true).
 * Live: sent through Twilio. Before launch the business number must be registered for A2P 10DLC,
 * and texts go only to provider users who turned on "Text me urgent requests" (TCPA consent, time-stamped).
 */
async function deliver(userId: number | null, to: string, kind: string, body: string, at: Date) {
  const simulated = config.demoMode;
  const row = await one<{ id: number }>("INSERT INTO sms_log(user_id,to_phone,kind,body,simulated,status,send_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
    [userId, to, kind, body, simulated, simulated ? "simulated" : "queued", at]);
  if (simulated) return;
  const send = async () => {
    try { await sendText(to, body); await q("UPDATE sms_log SET status='sent' WHERE id=$1", [row!.id]); }
    catch { await q("UPDATE sms_log SET status='failed' WHERE id=$1", [row!.id]).catch(() => {}); }
  };
  const wait = at.getTime() - Date.now();
  if (wait > 0) setTimeout(send, wait).unref?.(); else await send();
}

/** Urgent request: text each alerted provider's owner and dispatchers who opted in, at the moment their tier gets the alert. */
export async function textUrgentAlerts(r: { id: number; service: string; lat: number; lng: number }, offers: { provider_id: number; notify_at: Date }[]) {
  if (!offers.length || !(await getSettings()).sms_alerts_enabled) return;
  const users = await q(`SELECT u.id, u.phone, u.provider_id, p.lat, p.lng FROM users u JOIN providers p ON p.id=u.provider_id
      WHERE u.provider_id = ANY($1) AND u.provider_role IN ('owner','dispatcher') AND u.sms_alerts_consent_at IS NOT NULL AND u.phone IS NOT NULL AND NOT u.blocked`,
    [offers.map((o) => o.provider_id)]);
  const svc = SERVICES.find((s) => s.id === r.service)?.label ?? r.service;
  for (const u of users) {
    const o = offers.find((x) => x.provider_id === u.provider_id)!;
    const d = Math.round(miles(u.lat, u.lng, r.lat, r.lng));
    await deliver(u.id, u.phone, "urgent_alert", `HeyBigTruck: URGENT ${svc} request about ${d} mi away. Open the app to accept within 10 min. Reply STOP to opt out.`, new Date(o.notify_at));
  }
}

/** Pay link to a dispatcher (they typed the number themselves; this is a one-off transactional text). */
export async function textDispatcher(byUserId: number, phone: string, body: string) {
  await deliver(null, phone, "pay_link", body, new Date());
  void byUserId;
}
