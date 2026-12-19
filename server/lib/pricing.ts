import { one, q } from "../db.ts";
import { getSettings } from "./settings.ts";

/**
 * Pricing rules (decided by Kris, 2026-12-11, LP15): customers pay no fees. HeyBigTruck earns only a
 * commission: a % of each completed job, taken from the provider's payout.
 * - Discounts are shown to the customer and paid by the provider.
 * - At most one provider-side and one customer-side discount apply (the best of each). Customer-side
 *   discounts only apply with providers that ticked "accepts customer discounts".
 * customer total = quote - discount;  commission = total x %;  provider payout = total - commission;  platform = commission.
 * DB columns keep their old names: markup_percent / markup_cents hold the commission; fee_cents is always 0.
 */
export interface Markup { percent: number; feeCents: number; ruleId: number | null; scope: string }
export interface AppliedDiscount { id: number; scope: "provider" | "customer"; label: string; cents: number }
export interface Breakdown {
  quote_cents: number; markup_percent: number; markup_cents: number; fee_cents: number;
  discount_cents: number; discounts: AppliedDiscount[]; total_cents: number; provider_payout_cents: number; platform_cents: number;
}

const dollars = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;
export const discountLabel = (d: { kind: string; percent?: number | string | null; amount_cents?: number | null; label?: string }) =>
  d.label || (d.kind === "percent" ? `${Number(d.percent)}% off` : `${dollars(d.amount_cents ?? 0)} off`);

const discountCents = (d: any, quote: number) => d.kind === "percent" ? Math.round(quote * Number(d.percent) / 100) : Math.min(quote, d.amount_cents);

export function computeBreakdown(quoteCents: number, markup: Markup, candidates: any[]): Breakdown {
  const best = (scope: string) => candidates.filter((d) => d.scope === scope)
    .map((d) => ({ id: d.id, scope, label: discountLabel(d), cents: discountCents(d, quoteCents) }))
    .sort((a, b) => b.cents - a.cents)[0];
  const applied = [best("provider"), best("customer")].filter(Boolean) as AppliedDiscount[];
  // Never discount more than the provider's quote.
  let room = quoteCents;
  for (const d of applied) { d.cents = Math.min(d.cents, room); room -= d.cents; }
  const discount = applied.reduce((s, d) => s + d.cents, 0);
  const total = quoteCents - discount;
  const commission = Math.round(total * markup.percent / 100);
  return {
    quote_cents: quoteCents, markup_percent: markup.percent, markup_cents: commission, fee_cents: 0,
    discount_cents: discount, discounts: applied.filter((d) => d.cents > 0),
    total_cents: total,
    provider_payout_cents: total - commission,
    platform_cents: commission,
  };
}

export async function markupFor(providerId: number, service: string): Promise<Markup> {
  if (!(await getSettings()).markup_enabled) return { percent: 0, feeCents: 0, ruleId: null, scope: "off" };
  const r = await one(`SELECT id, scope, percent, fee_cents FROM markup_rules WHERE active AND
      ((scope='provider' AND provider_id=$1) OR (scope='service' AND service=$2) OR scope='global')
      ORDER BY CASE scope WHEN 'provider' THEN 1 WHEN 'service' THEN 2 ELSE 3 END LIMIT 1`, [providerId, service]);
  return r ? { percent: Number(r.percent), feeCents: r.fee_cents, ruleId: r.id, scope: r.scope } : { percent: 0, feeCents: 0, ruleId: null, scope: "none" };
}

/** LP15: customers and dispatchers see the price they pay, never the provider's commission or payout. */
export function customerQuote<T extends Record<string, any> | null | undefined>(qt: T) {
  if (!qt) return qt;
  const { markup_percent: _a, markup_cents: _b, fee_cents: _c, provider_payout_cents: _d, platform_cents: _e, ...rest } = qt;
  return rest;
}

const LIVE = `d.active AND (d.starts_at IS NULL OR d.starts_at <= now()) AND (d.ends_at IS NULL OR d.ends_at > now())`;

/** Discounts that would apply right now for this provider, customer and service. */
export async function discountsFor(providerId: number, customerId: number | null, service: string): Promise<any[]> {
  if (!(await getSettings()).discounts_enabled) return [];
  return q(`SELECT d.* FROM discounts d JOIN providers p ON p.id=$1
     WHERE ${LIVE} AND (d.services = '{}' OR $3 = ANY(d.services)) AND (
       (d.scope='provider' AND d.provider_id=$1) OR
       (d.scope='customer' AND d.customer_id=$2 AND p.accepts_customer_discounts))`, [providerId, customerId, service]);
}

/** Best active provider-side discount label per provider (search and profile badges). */
export async function providerDiscountBadges(ids: number[]): Promise<Map<number, string>> {
  if (!ids.length || !(await getSettings()).discounts_enabled) return new Map();
  const rows = await q(`SELECT DISTINCT ON (d.provider_id) d.* FROM discounts d WHERE d.scope='provider' AND d.provider_id = ANY($1) AND ${LIVE}
      ORDER BY d.provider_id, COALESCE(d.percent,0) DESC, COALESCE(d.amount_cents,0) DESC`, [ids]);
  return new Map(rows.map((d) => [d.provider_id, discountLabel(d)]));
}

export async function priceQuote(providerId: number, customerId: number, service: string, quoteCents: number) {
  return computeBreakdown(quoteCents, await markupFor(providerId, service), await discountsFor(providerId, customerId, service));
}
