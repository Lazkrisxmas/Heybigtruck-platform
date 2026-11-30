import { q } from "../db.ts";

/**
 * F7 trust score (0-100), shown on search cards and profiles with its parts, so a provider can see why.
 *   40%  customer ratings for truck condition and honesty (falls back to the overall rating for older reviews)
 *   30%  arrival check: how often customers said "the truck matches the profile"
 *   30%  verification: business documents approved (half) and at least one verified truck or equipment (half)
 * With no data yet, a part counts as 0.8 ("neutral") so new providers aren't punished, and the score is labelled "New".
 */
export interface Trust {
  score: number; label: "New" | "High" | "Good" | "Building";
  parts: { ratings: number | null; match_rate: number | null; matches: number; docs: boolean; verified_assets: number };
  jobs_done: number;
}

const NEUTRAL = 0.8;

export async function trustFor(ids: number[]): Promise<Map<number, Trust>> {
  if (!ids.length) return new Map();
  const rows = await q(`SELECT p.id, p.docs_status,
      (SELECT count(*) FROM requests r WHERE r.accepted_provider_id=p.id AND r.status='done')::int AS done,
      (SELECT avg((COALESCE(truck_condition, (speed+price+quality+communication)/4.0) + COALESCE(honesty, (speed+price+quality+communication)/4.0)) / 2.0)
         FROM reviews WHERE provider_id=p.id AND NOT hidden)::float AS ratings,
      (SELECT count(*) FILTER (WHERE customer_match) FROM requests WHERE accepted_provider_id=p.id)::int AS match_yes,
      (SELECT count(*) FILTER (WHERE customer_match IS NOT NULL) FROM requests WHERE accepted_provider_id=p.id)::int AS match_n,
      (SELECT count(*) FROM assets a WHERE a.provider_id=p.id AND a.status='approved')::int AS verified_assets
    FROM providers p WHERE p.id = ANY($1)`, [ids]);
  return new Map(rows.map((r) => {
    const ratings = r.ratings == null ? null : r.ratings / 5;
    const match = r.match_n ? r.match_yes / r.match_n : null;
    const docs = r.docs_status === "approved";
    const verification = (docs ? 0.5 : 0) + (r.verified_assets > 0 ? 0.5 : 0);
    const score = Math.round(100 * (0.4 * (ratings ?? NEUTRAL) + 0.3 * (match ?? NEUTRAL) + 0.3 * verification));
    const label: Trust["label"] = r.done < 3 ? "New" : score >= 85 ? "High" : score >= 70 ? "Good" : "Building";
    return [r.id, { score, label, jobs_done: r.done,
      parts: { ratings: ratings == null ? null : Math.round(ratings * 50) / 10, match_rate: match == null ? null : Math.round(match * 100), matches: r.match_n, docs, verified_assets: r.verified_assets } }];
  }));
}
