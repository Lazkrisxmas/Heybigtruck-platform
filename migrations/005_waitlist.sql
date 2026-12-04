-- W1-W8 waitlist (approved 2026-12-05). Public sign-ups before launch: clients (drivers, owner-operators, fleets)
-- and providers (shops, mobile mechanics, tow, tire). Kept apart from users: nobody here has an app account yet.
-- Demo reset does not touch this table.
CREATE TABLE waitlist (
  id            serial PRIMARY KEY,
  side          text NOT NULL CHECK (side IN ('client','provider')),
  role          text NOT NULL,
  name          text NOT NULL,
  company       text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',            -- +1XXXXXXXXXX or ''
  zip           text NOT NULL,
  zip3          text NOT NULL,                       -- first 3 digits, for "vote for your city"
  in_launch_metro boolean NOT NULL DEFAULT false,
  services      text[] NOT NULL DEFAULT '{}',        -- providers: what they offer
  -- Consent is stored with the exact wording shown, so it can be proven later (TCPA / CAN-SPAM).
  consent_sms   boolean NOT NULL DEFAULT false,
  consent_email boolean NOT NULL DEFAULT false,
  consent_text  text NOT NULL DEFAULT '',
  consent_at    timestamptz,
  token_hash    text NOT NULL UNIQUE,                -- the sign-up's private key (kept in their browser) for the poll and status
  ref_code      text NOT NULL UNIQUE,                -- public share code
  referred_by   integer REFERENCES waitlist(id) ON DELETE SET NULL,
  poll          jsonb NOT NULL DEFAULT '{}',
  poll_at       timestamptz,
  interview_ok  boolean,
  status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','not_a_fit','removed')),
  notes         text NOT NULL DEFAULT '',
  ip_hash       text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (email <> '' OR phone <> '')
);
CREATE UNIQUE INDEX waitlist_email ON waitlist (lower(email)) WHERE email <> '';
CREATE UNIQUE INDEX waitlist_phone ON waitlist (phone) WHERE phone <> '';
CREATE INDEX waitlist_side ON waitlist (side, created_at);
CREATE INDEX waitlist_zip3 ON waitlist (zip3);
CREATE INDEX waitlist_referred ON waitlist (referred_by);

-- Public page settings (Admin > Waitlist). Counters stay hidden until real sign-ups pass the threshold.
INSERT INTO app_settings(key, value) VALUES ('waitlist', '{
  "metro_name": "Dallas–Fort Worth",
  "metro_zip3": ["750","751","752","753","760","761","762"],
  "provider_goal": 50,
  "show_counts": false,
  "count_threshold": 25,
  "beta_text": ""
}') ON CONFLICT (key) DO NOTHING;
