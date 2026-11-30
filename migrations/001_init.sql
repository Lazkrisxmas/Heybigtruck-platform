-- HeyBigTruck schema. Numbered SQL migrations are the source of truth. No sample data in migrations.

CREATE TABLE providers (
  id               serial PRIMARY KEY,
  name             text NOT NULL,
  business_type    text NOT NULL,
  categories       text[] NOT NULL DEFAULT '{}',
  about            text NOT NULL DEFAULT '',
  city             text NOT NULL DEFAULT '',
  state            text NOT NULL DEFAULT '',
  lat              double precision NOT NULL,
  lng              double precision NOT NULL,
  radius_miles     integer NOT NULL DEFAULT 25,
  open_24_7        boolean NOT NULL DEFAULT false,
  hours            text NOT NULL DEFAULT '',
  mobile_service   boolean NOT NULL DEFAULT false,
  brands           text[] NOT NULL DEFAULT '{}',
  years_in_business integer NOT NULL DEFAULT 0,
  rate_guide       text NOT NULL DEFAULT '',
  photos           text[] NOT NULL DEFAULT '{}',
  license_file     integer,
  insurance_file   integer,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  tier             text NOT NULL DEFAULT 'pro' CHECK (tier IN ('basic','pro','premium')),
  trial_ends_at    timestamptz,
  subscription     text NOT NULL DEFAULT 'trial' CHECK (subscription IN ('trial','active','past_due','cancelled')),
  jobs_completed   integer NOT NULL DEFAULT 0,
  avg_reply_minutes integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             serial PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('customer','provider','admin')),
  name           text NOT NULL,
  email          text UNIQUE,
  phone          text UNIQUE,
  password_hash  text,
  phone_verified_at timestamptz,
  admin_role     text CHECK (admin_role IN ('owner','operations','support','finance')),
  provider_id    integer REFERENCES providers(id) ON DELETE CASCADE,
  provider_role  text CHECK (provider_role IN ('owner','dispatcher','technician')),
  company        text NOT NULL DEFAULT '',
  blocked        boolean NOT NULL DEFAULT false,
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'customer' OR phone IS NOT NULL),
  CHECK (kind <> 'admin' OR admin_role IS NOT NULL),
  CHECK (kind <> 'provider' OR (provider_id IS NOT NULL AND provider_role IS NOT NULL))
);

CREATE TABLE otp_codes (
  id          serial PRIMARY KEY,
  challenge   text NOT NULL UNIQUE,
  user_id     integer REFERENCES users(id) ON DELETE CASCADE,
  phone       text,
  purpose     text NOT NULL CHECK (purpose IN ('signup','signin')),
  code_hash   text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}',
  attempts    integer NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trusted_devices (
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_hash text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_hash)
);

CREATE TABLE sessions (
  token_hash  text PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE plans (
  tier            text PRIMARY KEY CHECK (tier IN ('basic','pro','premium')),
  name            text NOT NULL,
  price_cents     integer NOT NULL CHECK (price_cents >= 0),
  radius_miles    integer NOT NULL,
  max_categories  integer NOT NULL,
  alert_delay_urgent_sec  integer NOT NULL,
  alert_delay_planned_sec integer NOT NULL,
  badge           boolean NOT NULL DEFAULT false,
  sort            integer NOT NULL
);
-- Plan limits are product settings, not sample data. Prices are DEMO placeholders; final pricing is not decided.
INSERT INTO plans VALUES
 ('basic',   'Basic',   10000,  25, 1, 120, 3600, false, 1),
 ('pro',     'Pro',     25000,  75, 3,  60, 1800, false, 2),
 ('premium', 'Premium', 45000, 150, 99,  0,    0, true,  3);

CREATE TABLE files (
  id          serial PRIMARY KEY,
  owner_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stored_name text NOT NULL,
  mime        text NOT NULL,
  size        integer NOT NULL,
  public      boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE requests (
  id            serial PRIMARY KEY,
  customer_id   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode          text NOT NULL CHECK (mode IN ('quick','direct')),
  target_provider_id integer REFERENCES providers(id),
  service       text NOT NULL,
  truck_type    text NOT NULL,
  truck_details text NOT NULL DEFAULT '',
  description   text NOT NULL,
  urgency       text NOT NULL CHECK (urgency IN ('urgent','planned')),
  lat           double precision NOT NULL,
  lng           double precision NOT NULL,
  address       text NOT NULL DEFAULT '',
  photos        integer[] NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','on_the_way','in_progress','done','cancelled','expired')),
  accepted_provider_id integer REFERENCES providers(id),
  accepted_at   timestamptz,
  expires_at    timestamptz NOT NULL,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (mode <> 'direct' OR target_provider_id IS NOT NULL)
);
CREATE INDEX requests_status ON requests(status, expires_at);
CREATE INDEX requests_customer ON requests(customer_id, created_at DESC);
CREATE INDEX requests_provider ON requests(accepted_provider_id, created_at DESC);

CREATE TABLE request_offers (
  request_id  integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  notify_at   timestamptz NOT NULL,
  distance_miles double precision NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','declined','taken','won','expired')),
  PRIMARY KEY (request_id, provider_id)
);
CREATE INDEX offers_provider ON request_offers(provider_id, status, notify_at);

CREATE TABLE request_events (
  id          serial PRIMARY KEY,
  request_id  integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  status      text NOT NULL,
  note        text NOT NULL DEFAULT '',
  actor_id    integer REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_request ON request_events(request_id, created_at);

CREATE TABLE messages (
  id          serial PRIMARY KEY,
  request_id  integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  sender_id   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_request ON messages(request_id, created_at);

CREATE TABLE reviews (
  id            serial PRIMARY KEY,
  request_id    integer NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE,
  customer_id   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id   integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  speed         smallint NOT NULL CHECK (speed BETWEEN 1 AND 5),
  price         smallint NOT NULL CHECK (price BETWEEN 1 AND 5),
  quality       smallint NOT NULL CHECK (quality BETWEEN 1 AND 5),
  communication smallint NOT NULL CHECK (communication BETWEEN 1 AND 5),
  body          text NOT NULL DEFAULT '',
  hidden        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_provider ON reviews(provider_id, created_at DESC);

CREATE TABLE reports (
  id          serial PRIMARY KEY,
  request_id  integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  reporter_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','upheld','dismissed')),
  admin_note  text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, provider_id)
);

CREATE TABLE blocked_phones (
  phone      text PRIMARY KEY,
  reason     text NOT NULL,
  blocked_by integer REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id         serial PRIMARY KEY,
  actor_id   integer REFERENCES users(id) ON DELETE SET NULL,
  action     text NOT NULL,
  target     text NOT NULL DEFAULT '',
  details    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_created ON audit_log(created_at DESC);
