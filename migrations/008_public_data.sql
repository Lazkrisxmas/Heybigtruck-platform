-- Batch 2 (Z1, Z2): cache of public NHTSA answers (no login, no personal data). Kept 30 days.
CREATE TABLE public_data_cache (
  key        text PRIMARY KEY,           -- e.g. vin:1FUJ..., recalls:2019|freightliner|cascadia
  value      jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE customer_trucks ADD COLUMN vin_decoded jsonb;   -- the decoder's answer saved with the truck (engine, GVWR, body)
