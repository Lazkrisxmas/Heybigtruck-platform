-- Stress-test fixes S1-S12 (2026-11-29). One admin queue for every risk signal, plus the fields each fix needs.

-- S3 live tracking: impossible jumps are ignored and counted.
ALTER TABLE requests ADD COLUMN gps_jumps integer NOT NULL DEFAULT 0;
-- S4 arrival: how far the phone was from the job pin when the provider tapped "Arrived" (null = no GPS).
ALTER TABLE requests ADD COLUMN arrival_miles numeric(7,2);
ALTER TABLE requests ADD COLUMN arrival_gps boolean NOT NULL DEFAULT false;
-- S6 fair cancels.
ALTER TABLE requests ADD COLUMN cancel_reason text NOT NULL DEFAULT '';
ALTER TABLE requests ADD COLUMN cancelled_late boolean NOT NULL DEFAULT false;
ALTER TABLE requests ADD COLUMN cancelled_at timestamptz;
-- S7 price-jump guard: how much higher than the first quote on the job.
ALTER TABLE quotes ADD COLUMN jump_percent integer NOT NULL DEFAULT 0;
-- S5 duplicate USDOT: provider can't take new jobs until HeyBigTruck clears it.
ALTER TABLE providers ADD COLUMN usdot_clash boolean NOT NULL DEFAULT false;
-- S10 payout hold (payments are simulated; this is the switch the real payout will read).
ALTER TABLE payments ADD COLUMN payout_hold boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN hold_reason text NOT NULL DEFAULT '';
-- S12 provider reply to a review; admin hide reason.
ALTER TABLE reviews ADD COLUMN reply text;
ALTER TABLE reviews ADD COLUMN reply_at timestamptz;
ALTER TABLE reviews ADD COLUMN hide_reason text NOT NULL DEFAULT '';

-- S9 sign-in footprints (hashed IP and browser id) for the account-link check. Never shown to users.
CREATE TABLE user_signals (
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('ip','device')),
  value_hash text NOT NULL,
  last_seen  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, value_hash)
);
CREATE INDEX user_signals_value ON user_signals(kind, value_hash);

-- S1-S10 risk queue: every signal lands here with its kind; the risk score adds up the open ones.
CREATE TABLE risk_flags (
  id          serial PRIMARY KEY,
  kind        text NOT NULL,
  request_id  integer REFERENCES requests(id) ON DELETE CASCADE,
  provider_id integer REFERENCES providers(id) ON DELETE CASCADE,
  user_id     integer REFERENCES users(id) ON DELETE CASCADE,
  detail      text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','cleared','upheld')),
  admin_note  text NOT NULL DEFAULT '',
  decided_by  integer REFERENCES users(id) ON DELETE SET NULL,
  decided_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX risk_flags_open ON risk_flags(status, created_at DESC);
CREATE INDEX risk_flags_request ON risk_flags(request_id);
CREATE INDEX risk_flags_provider ON risk_flags(provider_id);
CREATE INDEX risk_flags_user ON risk_flags(user_id);
-- One flag of a kind per job (repeat signals don't stack up points on the same job).
CREATE UNIQUE INDEX risk_flags_once ON risk_flags(kind, request_id, COALESCE(provider_id, 0), COALESCE(user_id, 0)) WHERE request_id IS NOT NULL;
