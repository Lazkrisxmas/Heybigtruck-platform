-- F1-F9 (approved 2026-11-29): admin switches, live tracking, guided intake, chat upgrades,
-- truthful-provider verification, arrival check, trust score, book again, security basics.

-- F1: admin feature switches (one row per switch).
CREATE TABLE app_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_settings(key, value) VALUES
  ('payments_enabled', 'true'), ('discounts_enabled', 'true'), ('markup_enabled', 'true'),
  ('location_mismatch_miles', '25'), ('new_account_max_active', '2');

-- F3: guided intake (symptoms + answers) and the provider's "bringing these parts/tools" list.
ALTER TABLE requests ADD COLUMN intake jsonb NOT NULL DEFAULT '{}';
ALTER TABLE requests ADD COLUMN prep_items text[] NOT NULL DEFAULT '{}';
ALTER TABLE requests ADD COLUMN prep_note text NOT NULL DEFAULT '';
-- F9 fake-address guard: where the customer's phone was when they posted, and whether the pin looked wrong.
ALTER TABLE requests ADD COLUMN device_lat double precision;
ALTER TABLE requests ADD COLUMN device_lng double precision;
ALTER TABLE requests ADD COLUMN location_flag text NOT NULL DEFAULT '';

-- F2: live tracking while the provider is on the way (cleared on arrival).
ALTER TABLE requests ADD COLUMN track_lat double precision;
ALTER TABLE requests ADD COLUMN track_lng double precision;
ALTER TABLE requests ADD COLUMN track_at timestamptz;
ALTER TABLE requests ADD COLUMN eta_minutes integer;

-- F6: arrival check.
ALTER TABLE requests ADD COLUMN arrival_photo integer REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE requests ADD COLUMN arrival_asset_id integer;
ALTER TABLE requests ADD COLUMN arrived_at timestamptz;
ALTER TABLE requests ADD COLUMN customer_match boolean;
ALTER TABLE requests ADD COLUMN customer_match_note text NOT NULL DEFAULT '';

-- F4: chat photos, read receipts, off-app flags.
ALTER TABLE messages ADD COLUMN photo_id integer REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN read_at timestamptz;
ALTER TABLE messages ADD COLUMN flag text NOT NULL DEFAULT '';
CREATE INDEX messages_flagged ON messages(created_at DESC) WHERE flag <> '';
ALTER TABLE messages ALTER COLUMN body DROP NOT NULL;

-- F5: content hash on every upload, so the same photo can't be reused as "proof".
ALTER TABLE files ADD COLUMN sha256 text;
CREATE INDEX files_sha ON files(sha256);

-- F5: business documents with expiry.
ALTER TABLE providers ADD COLUMN usdot text NOT NULL DEFAULT '';
ALTER TABLE providers ADD COLUMN insurance_expires_at date;
ALTER TABLE providers ADD COLUMN docs_status text NOT NULL DEFAULT 'missing' CHECK (docs_status IN ('missing','pending','approved','rejected','expired'));
ALTER TABLE providers ADD COLUMN docs_note text NOT NULL DEFAULT '';

-- F5: every truck, piece of equipment or service a provider declares is checked on its own.
CREATE TABLE assets (
  id            serial PRIMARY KEY,
  provider_id   integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('truck','equipment','service')),
  title         text NOT NULL,
  year          integer,
  make          text NOT NULL DEFAULT '',
  model         text NOT NULL DEFAULT '',
  plate         text NOT NULL DEFAULT '',
  vin           text NOT NULL DEFAULT '',
  services      text[] NOT NULL DEFAULT '{}',
  checklist     jsonb NOT NULL DEFAULT '{}',          -- roadworthiness answers
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','expired')),
  admin_note    text NOT NULL DEFAULT '',
  submitted_at  timestamptz,
  verified_at   timestamptz,
  verified_by   integer REFERENCES users(id) ON DELETE SET NULL,
  expires_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assets_provider ON assets(provider_id);
CREATE INDEX assets_pending ON assets(submitted_at) WHERE status='pending';

-- Each proof photo is taken live in the app: a one-time code the provider holds in the shot, plus GPS and time.
CREATE TABLE capture_challenges (
  id          serial PRIMARY KEY,
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  code        text NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE asset_photos (
  id           serial PRIMARY KEY,
  asset_id     integer NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  file_id      integer NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  shot         text NOT NULL,                          -- front, side, plate, equipment, tires, ...
  challenge_code text NOT NULL,
  lat          double precision,
  lng          double precision,
  captured_at  timestamptz NOT NULL DEFAULT now(),
  duplicate_of integer REFERENCES asset_photos(id) ON DELETE SET NULL
);
CREATE INDEX asset_photos_asset ON asset_photos(asset_id);

-- F7: trust signals from customers.
ALTER TABLE reviews ADD COLUMN truck_condition smallint CHECK (truck_condition BETWEEN 1 AND 5);
ALTER TABLE reviews ADD COLUMN honesty smallint CHECK (honesty BETWEEN 1 AND 5);

-- F8: favorites for "Book again".
CREATE TABLE favorites (
  customer_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, provider_id)
);

-- Attack lab run history (demo only).
CREATE TABLE lab_runs (
  id         serial PRIMARY KEY,
  scenario   text NOT NULL,
  passed     integer NOT NULL,
  failed     integer NOT NULL,
  report     jsonb NOT NULL,
  run_by     integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
