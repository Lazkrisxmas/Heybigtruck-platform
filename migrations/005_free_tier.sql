-- D1-D6 (approved by Kris 2026-12-06): free tier first. Customers get free tools (Truck File, Tow Bill Check,
-- Fair Price check, Safe Spot guide) and we measure demand before "Request help" is switched on in a metro.

-- D4: profile data, collected only with consent.
-- locale and fleet_size are shared with 005_handoff (main), so both files use IF NOT EXISTS.
ALTER TABLE users ADD COLUMN IF NOT EXISTS zip text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','es'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS fleet_size integer CHECK (fleet_size IS NULL OR fleet_size BETWEEN 1 AND 100000);
ALTER TABLE users ADD COLUMN repair_spend text NOT NULL DEFAULT '' CHECK (repair_spend IN ('','under_1k','1k_5k','5k_20k','over_20k'));
ALTER TABLE users ADD COLUMN data_consent_at timestamptz;

-- D1: the customer's own trucks (Truck File). Separate from provider "assets", which are verification records.
CREATE TABLE customer_trucks (
  id             serial PRIMARY KEY,
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname       text NOT NULL DEFAULT '',
  truck_type     text NOT NULL,
  year           integer CHECK (year IS NULL OR year BETWEEN 1950 AND 2100),
  make           text NOT NULL DEFAULT '',
  model          text NOT NULL DEFAULT '',
  vin            text NOT NULL DEFAULT '',
  miles_per_year integer CHECK (miles_per_year IS NULL OR miles_per_year BETWEEN 0 AND 400000),
  photo_id       integer REFERENCES files(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_trucks_user ON customer_trucks(user_id);

CREATE TABLE truck_reminders (
  id         serial PRIMARY KEY,
  truck_id   integer NOT NULL REFERENCES customer_trucks(id) ON DELETE CASCADE,
  title      text NOT NULL,
  due_on     date NOT NULL,
  done_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX truck_reminders_truck ON truck_reminders(truck_id);

-- D1: free Tow Bill Check (a person reviews the bill; not legal advice).
CREATE TABLE tow_bill_checks (
  id           serial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_id      integer REFERENCES files(id) ON DELETE SET NULL,
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 0 AND 10000000),
  miles        integer CHECK (miles IS NULL OR miles BETWEEN 0 AND 2000),
  city         text NOT NULL DEFAULT '',
  notes        text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered')),
  verdict      text CHECK (verdict IN ('looks_fair','ask_questions','looks_high')),
  reply        text NOT NULL DEFAULT '',
  answered_by  integer REFERENCES users(id) ON DELETE SET NULL,
  answered_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tow_bill_checks_open ON tow_bill_checks(created_at) WHERE status='open';

-- D5: demand signals ("Request help" taps while help is off) and the willingness-to-pay survey.
CREATE TABLE demand_signals (
  id         serial PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('help_tap')),
  service    text NOT NULL DEFAULT '',
  zip        text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX demand_signals_kind ON demand_signals(kind, created_at);

CREATE TABLE wtp_survey (
  user_id    integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  answer     text NOT NULL CHECK (answer IN ('yes','maybe','no')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- D6: "Request help" switch. On in the demo; set Off for the free-tier launch until the D5 gates are met.
INSERT INTO app_settings(key, value) VALUES ('request_help_enabled', 'true') ON CONFLICT (key) DO NOTHING;
