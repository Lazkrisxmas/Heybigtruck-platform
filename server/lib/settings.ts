import { q } from "../db.ts";

/** F1 admin switches. Read on every use (tiny table) so a change takes effect at once on every server. */
export interface Settings {
  payments_enabled: boolean;
  discounts_enabled: boolean;
  markup_enabled: boolean;
  location_mismatch_miles: number;
  new_account_max_active: number;
  // Stress-test fixes (S3-S10)
  gps_max_mph: number;            // S3: live pings implying a faster speed are ignored and counted
  arrival_max_miles: number;      // S4: "arrived far from your pin" beyond this
  late_cancel_limit: number;      // S6: late cancels in 30 days before the customer is limited to 1 active request
  trip_fee_enabled: boolean;      // S6: off by default (payments on hold); when on, late cancels show and record a trip fee
  trip_fee_cents: number;
  price_jump_percent: number;     // S7: warn the customer when a new quote is this much above the first
  risk_mode: "shadow" | "enforce"; // S10: shadow = scores shown, no action
  payout_hold_max_hours: number;  // S10: a held payout must be decided within this many hours
  risk_weights: Record<string, number>;
  request_help_enabled: boolean;   // D6: off = free tier only; "Request help" shows "Coming soon" and records the tap
  // Handoff (2026-12-09)
  subscriptions_enabled: boolean;  // D1: off = $0/month pilot; HeyBigTruck earns the platform fee on jobs paid in the app
  extra_services_enabled: boolean; // D3: off = Repair, Tires, Towing only
  sms_alerts_enabled: boolean;     // H17: urgent-request texts to providers who opted in
}
export const RISK_WEIGHTS: Record<string, number> = {
  offapp_chat: 15, link: 5, lookalike_link: 30, location_mismatch: 20, no_gps: 5, gps_jump: 20, arrival_far: 20, arrival_no_gps: 5,
  price_jump: 15, customer_report: 20, provider_report: 15, late_cancel: 10, shared_device: 40, shared_ip: 15, shared_phone: 50,
  reused_blocked: 50, usdot_clash: 40, new_account: 5,
};
export const DEFAULTS: Settings = { payments_enabled: true, discounts_enabled: true, markup_enabled: true, location_mismatch_miles: 25, new_account_max_active: 2,
  gps_max_mph: 100, arrival_max_miles: 0.5, late_cancel_limit: 3, trip_fee_enabled: false, trip_fee_cents: 7500, price_jump_percent: 25,
  risk_mode: "shadow", payout_hold_max_hours: 48, risk_weights: RISK_WEIGHTS,
  subscriptions_enabled: false, extra_services_enabled: false, sms_alerts_enabled: true, request_help_enabled: true };

export async function getSettings(): Promise<Settings> {
  const rows = await q<{ key: keyof Settings; value: any }>("SELECT key, value FROM app_settings");
  const s: any = { ...DEFAULTS };
  for (const r of rows) if (r.key in DEFAULTS) s[r.key] = r.value;
  s.risk_weights = { ...RISK_WEIGHTS, ...(s.risk_weights ?? {}) };
  return s;
}

export async function setSetting(key: keyof Settings, value: unknown, by: number) {
  await q(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES ($1,$2,$3,now())
           ON CONFLICT (key) DO UPDATE SET value=$2, updated_by=$3, updated_at=now()`, [key, JSON.stringify(value), by]);
}
