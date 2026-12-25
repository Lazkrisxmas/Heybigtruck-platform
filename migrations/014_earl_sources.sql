-- Big Earl knowledge base with sources and trigger words (K1-K8, approved by Kris 2026-12-25).
-- K1: the source list every truck card cites. Tier A = US government (public domain), B = free but copyrighted (link + our own words), C = do not use.
CREATE TABLE IF NOT EXISTS earl_sources (
  id          serial PRIMARY KEY,
  slug        text UNIQUE,
  tier        text NOT NULL CHECK (tier IN ('A','B','C')),
  title       text NOT NULL,
  publisher   text NOT NULL DEFAULT '',
  url         text NOT NULL DEFAULT '',
  topics      text NOT NULL DEFAULT '',
  note        text NOT NULL DEFAULT '',
  link_status text NOT NULL DEFAULT 'found' CHECK (link_status IN ('checked','found','broken')),
  checked_on  date,
  active      boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- K2/K3: truck cards cite a source (and the section or page) and carry trigger words.
-- New kinds: 'reference' (rules and federal guidance in our own words) and 'manual' ("see your manual" link cards by make).
ALTER TABLE earl_cards DROP CONSTRAINT IF EXISTS earl_cards_kind_check;
ALTER TABLE earl_cards ADD CONSTRAINT earl_cards_kind_check CHECK (kind IN ('rule','fact','faq','symptom','reference','manual'));
ALTER TABLE earl_cards ADD COLUMN IF NOT EXISTS source_id integer REFERENCES earl_sources(id) ON DELETE SET NULL;
ALTER TABLE earl_cards ADD COLUMN IF NOT EXISTS source_ref text NOT NULL DEFAULT '';
ALTER TABLE earl_cards ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
