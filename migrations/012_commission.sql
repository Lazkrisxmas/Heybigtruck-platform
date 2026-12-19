-- LP15 (Kris, Dec 11 2026): customers pay no HeyBigTruck fee. markup_rules now holds the commission %,
-- taken from the provider payout (server/lib/pricing.ts). The flat customer fee is retired.
UPDATE markup_rules SET fee_cents = 0 WHERE fee_cents <> 0;
UPDATE markup_rules SET active = false WHERE active AND scope = 'service' AND service = 'financing' AND percent = 0;
