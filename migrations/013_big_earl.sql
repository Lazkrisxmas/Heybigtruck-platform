-- Big Earl, the AI helper on the public page (AI1-AI12, approved by Kris 2026-12-14).
-- Cards are the knowledge base: Earl answers only from active cards. Chats are kept 90 days (AI9).

CREATE TABLE IF NOT EXISTS earl_cards (
  id           serial PRIMARY KEY,
  slug         text UNIQUE,                       -- set on seeded cards so a re-seed never duplicates them
  kind         text NOT NULL CHECK (kind IN ('rule','fact','faq','symptom')),
  title        text NOT NULL,
  body         text NOT NULL,
  lang         text NOT NULL DEFAULT 'en' CHECK (lang IN ('en','es')),
  active       boolean NOT NULL DEFAULT true,
  -- AI4: a truck know-how card is served to the public chat only after a certified diesel mechanic has reviewed it.
  reviewed_by  text NOT NULL DEFAULT '',
  reviewed_at  timestamptz,
  updated_by   integer REFERENCES users(id),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- AI3: every save is logged with who changed what.
CREATE TABLE IF NOT EXISTS earl_card_log (
  id         bigserial PRIMARY KEY,
  card_id    integer NOT NULL REFERENCES earl_cards(id) ON DELETE CASCADE,
  user_id    integer REFERENCES users(id),
  action     text NOT NULL,
  before     jsonb,
  after      jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS earl_chats (
  id          bigserial PRIMARY KEY,
  token_hash  text NOT NULL UNIQUE,                -- the visitor's browser keeps the token; only its hash is stored
  ip_hash     text NOT NULL DEFAULT '',            -- hashed, for the per-visitor daily limit only
  lang        text NOT NULL DEFAULT 'en',
  source      text NOT NULL DEFAULT 'public' CHECK (source IN ('public','admin_test')),
  led_to_signup  boolean NOT NULL DEFAULT false,
  handed_to_staff boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS earl_chats_ip ON earl_chats(ip_hash, created_at);

CREATE TABLE IF NOT EXISTS earl_messages (
  id          bigserial PRIMARY KEY,
  chat_id     bigint NOT NULL REFERENCES earl_chats(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user','earl')),
  text        text NOT NULL,                       -- card numbers and SSN-like numbers are masked before saving
  -- why Earl answered the way he did: model / emergency / safety_stop / off_duty / over_budget / offline
  route       text NOT NULL DEFAULT '',
  unanswered  boolean NOT NULL DEFAULT false,      -- Earl said he didn't know: shows in Admin > Big Earl > To review
  unhelpful   boolean NOT NULL DEFAULT false,      -- the visitor pressed "Not helpful"
  reviewed    boolean NOT NULL DEFAULT false,      -- staff dealt with it
  model       text NOT NULL DEFAULT '',
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens  integer NOT NULL DEFAULT 0,
  cache_write_tokens integer NOT NULL DEFAULT 0,
  cost_microusd bigint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS earl_messages_chat ON earl_messages(chat_id, id);
CREATE INDEX IF NOT EXISTS earl_messages_review ON earl_messages(created_at) WHERE (unanswered OR unhelpful) AND NOT reviewed;

-- AI6: spend is counted per calendar month (UTC) so the monthly cap survives chat deletion after 90 days.
CREATE TABLE IF NOT EXISTS earl_spend (
  month          text PRIMARY KEY,                 -- 'YYYY-MM'
  cost_microusd  bigint NOT NULL DEFAULT 0,
  replies        integer NOT NULL DEFAULT 0
);
