-- Build & Strategy Handoff (approved by Kris 2026-12-09): D1-D3 and H10-H19.
-- Combined with PR 2 (C4, approved 2026-12-10): every shared column uses IF NOT EXISTS so this file runs before or after 005_free_tier.

-- D1 / D3 switches (pilot defaults: no provider subscription, Repair / Tires / Towing only).
INSERT INTO app_settings(key, value) VALUES
  ('subscriptions_enabled', 'false'), ('extra_services_enabled', 'false'), ('sms_alerts_enabled', 'true')
ON CONFLICT (key) DO NOTHING;

-- H12 fleet fields: on the job, and saved on the customer's account to prefill.
ALTER TABLE requests ADD COLUMN IF NOT EXISTS vin text NOT NULL DEFAULT '' CHECK (vin = '' OR vin ~ '^[A-HJ-NPR-Z0-9]{17}$');
ALTER TABLE requests ADD COLUMN IF NOT EXISTS unit_number text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS fleet_size integer CHECK (fleet_size IS NULL OR fleet_size BETWEEN 1 AND 100000);
ALTER TABLE users ADD COLUMN IF NOT EXISTS dispatcher_name text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS dispatcher_phone text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS dispatcher_email text NOT NULL DEFAULT '';
-- H18 language.
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','es'));
-- H17 TCPA: the moment a provider user agreed to automated job texts (null = no texts).
ALTER TABLE users ADD COLUMN IF NOT EXISTS sms_alerts_consent_at timestamptz;

-- H10 "Send to dispatcher": a one-time pay link. Only a hash of the token is stored.
-- A database that ran an early PR 2 build has a different pay_links table (demo data only): replace it.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='pay_links' AND column_name='status') THEN
    ALTER TABLE payments DROP COLUMN IF EXISTS pay_link_id;
    DROP TABLE pay_links;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS pay_links (
  id           serial PRIMARY KEY,
  request_id   integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  quote_id     integer NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  created_by   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_to_name text NOT NULL DEFAULT '',
  sent_to      text NOT NULL DEFAULT '',
  expires_at   timestamptz NOT NULL,
  opened_at    timestamptz,
  paid_at      timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pay_links_request ON pay_links(request_id);

-- H15 / H16 payment methods, who paid, split parts, fleet money codes waiting for a staff check, refunds.
ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check CHECK (method IN ('card','apple_pay','google_pay','ach','money_code','split'));
ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check CHECK (status IN ('paid','pending_verification','refunded','partially_refunded'));
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer text NOT NULL DEFAULT 'customer' CHECK (payer IN ('customer','dispatcher'));
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_name text NOT NULL DEFAULT '';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS parts jsonb NOT NULL DEFAULT '[]';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_cents integer NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS money_code_secret text;          -- full code, only until staff verify or reject it
ALTER TABLE payments ADD COLUMN IF NOT EXISTS verified_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS verified_at timestamptz;

-- D2 Dispute & Refund Policy.
CREATE TABLE disputes (
  id                serial PRIMARY KEY,
  request_id        integer NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE,
  payment_id        integer NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  opened_by         integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason            text NOT NULL,
  details           text NOT NULL DEFAULT '',
  provider_response text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','refund_full','refund_partial','denied')),
  refund_cents      integer NOT NULL DEFAULT 0,
  decided_by        integer REFERENCES users(id) ON DELETE SET NULL,
  decision_note     text NOT NULL DEFAULT '',
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- H14 insurance by type, each with its own expiry.
CREATE TABLE provider_policies (
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('general_liability','garagekeepers','on_hook')),
  file_id     integer REFERENCES files(id) ON DELETE SET NULL,
  expires_at  date,
  PRIMARY KEY (provider_id, kind)
);
INSERT INTO provider_policies(provider_id, kind, file_id, expires_at)
  SELECT id, 'general_liability', insurance_file, insurance_expires_at FROM providers WHERE insurance_file IS NOT NULL;

-- H19 FMCSA lookup result.
ALTER TABLE providers ADD COLUMN IF NOT EXISTS fmcsa jsonb;
ALTER TABLE providers ADD COLUMN IF NOT EXISTS fmcsa_checked_at timestamptz;

-- H17 every text the app sends (or would send, in the demo).
CREATE TABLE sms_log (
  id         serial PRIMARY KEY,
  user_id    integer REFERENCES users(id) ON DELETE SET NULL,
  to_phone   text NOT NULL,
  kind       text NOT NULL,
  body       text NOT NULL,
  simulated  boolean NOT NULL,
  status     text NOT NULL DEFAULT 'sent',
  send_at    timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
