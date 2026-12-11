-- LP11 (approved 2026-12-11): "Ask us a question" on the public landing page. Answered by staff from Admin > Waitlist.
-- The contact is used only to answer the question. Rows are kept 12 months (see the Privacy Notice, Waitlist section).
CREATE TABLE waitlist_questions (
  id          serial PRIMARY KEY,
  side        text NOT NULL DEFAULT 'client' CHECK (side IN ('client','provider')),
  name        text NOT NULL,
  contact     text NOT NULL,              -- email or phone, as typed
  question    text NOT NULL,
  lang        text NOT NULL DEFAULT 'en' CHECK (lang IN ('en','es')),
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new','answered','spam')),
  staff_note  text NOT NULL DEFAULT '',
  ip_hash     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX waitlist_questions_created ON waitlist_questions (created_at DESC);
