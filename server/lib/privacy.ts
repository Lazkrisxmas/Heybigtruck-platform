import { q, tx } from "../db.ts";

/** L3: how long precise location and device/network IDs are kept. Stated in the privacy notice; change both together. */
export const RETENTION_DAYS = 90;

/**
 * L3: deletes the phone's own GPS on requests, provider tracking leftovers and device/network IDs older than RETENTION_DAYS.
 * The map pin the customer chose stays on the job record (needed for disputes and the receipt).
 */
export async function purgeOldData() {
  const a = await q<{ n: number }>(`WITH x AS (UPDATE requests SET device_lat=NULL, device_lng=NULL
      WHERE device_lat IS NOT NULL AND created_at < now() - make_interval(days => $1) RETURNING 1) SELECT count(*)::int n FROM x`, [RETENTION_DAYS]);
  const b = await q<{ n: number }>(`WITH x AS (UPDATE requests SET track_lat=NULL, track_lng=NULL, track_at=NULL
      WHERE track_lat IS NOT NULL AND status NOT IN ('on_the_way') RETURNING 1) SELECT count(*)::int n FROM x`);
  const c = await q<{ n: number }>(`WITH x AS (DELETE FROM user_signals WHERE last_seen < now() - make_interval(days => $1) RETURNING 1) SELECT count(*)::int n FROM x`, [RETENTION_DAYS]);
  // C5: the text-message log (phone numbers and message text) is kept for RETENTION_DAYS, like device data.
  const d = await q<{ n: number }>(`WITH x AS (DELETE FROM sms_log WHERE created_at < now() - make_interval(days => $1) RETURNING 1) SELECT count(*)::int n FROM x`, [RETENTION_DAYS]);
  // C5: a fleet money code that staff never checked is wiped after 7 days; verify/reject already wipe it.
  const e = await q<{ n: number }>(`WITH x AS (UPDATE payments SET money_code_secret=NULL WHERE money_code_secret IS NOT NULL AND created_at < now() - interval '7 days' RETURNING 1)
      SELECT count(*)::int n FROM x`);
  // AI9: Big Earl chats (and their messages) are deleted after RETENTION_DAYS, as the chat notice says.
  const f = await q<{ n: number }>(`WITH x AS (DELETE FROM earl_chats WHERE created_at < now() - make_interval(days => $1) RETURNING 1) SELECT count(*)::int n FROM x`, [RETENTION_DAYS]);
  // Pay-link names/numbers typed for a dispatcher are cleared once the link is 30 days old (the payment keeps the payer's name).
  await q("UPDATE pay_links SET sent_to='' WHERE sent_to<>'' AND created_at < now() - interval '30 days'");
  return { deviceGps: a[0]?.n ?? 0, tracking: b[0]?.n ?? 0, signals: c[0]?.n ?? 0, smsLog: d[0]?.n ?? 0, moneyCodes: e[0]?.n ?? 0, earlChats: f[0]?.n ?? 0 };
}

export function startPurger() {
  const run = () => purgeOldData().catch((e) => console.error("purge", e));
  run();
  const t = setInterval(run, 6 * 60 * 60_000);
  t.unref?.();
}

/**
 * L4: delete a customer account. Name, phone, company and saved contacts are removed and the person is signed out everywhere.
 * Job and payment records stay, without the name, because providers and tax rules need them (stated in the privacy notice).
 */
export async function deleteCustomer(userId: number, byUserId: number | null) {
  await tx(async (c) => {
    const u = (await c.query("SELECT name, company FROM users WHERE id=$1 AND kind='customer' AND deleted_at IS NULL FOR UPDATE", [userId])).rows[0];
    if (!u) return;
    await c.query(`UPDATE users SET name='Deleted user', phone='deleted-' || id, email=NULL, company='', dispatcher_name='', dispatcher_phone='', dispatcher_email='', sms_alerts_consent_at=NULL, sms_consent_at=NULL,
        zip='', fleet_size=NULL, repair_spend='', data_consent_at=NULL, deleted_at=now() WHERE id=$1`, [userId]);
    await c.query("DELETE FROM sessions WHERE user_id=$1", [userId]);
    await c.query("DELETE FROM user_signals WHERE user_id=$1", [userId]);
    await c.query("DELETE FROM trusted_devices WHERE user_id=$1", [userId]);
    await c.query("DELETE FROM customer_trucks WHERE user_id=$1", [userId]);
    await c.query("DELETE FROM favorites WHERE customer_id=$1", [userId]);
    await c.query("UPDATE requests SET device_lat=NULL, device_lng=NULL, address='' WHERE customer_id=$1", [userId]);
    await c.query("UPDATE pay_links SET revoked_at=now() WHERE created_by=$1 AND paid_at IS NULL AND revoked_at IS NULL", [userId]);
    await c.query(`INSERT INTO data_requests(user_id,kind,status,who,done_at,done_by) VALUES ($1,'delete','done',$2,now(),$3)`,
      [userId, [u.name, u.company].filter(Boolean).join(", "), byUserId ?? userId]);
  });
}
