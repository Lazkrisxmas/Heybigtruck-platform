-- L1-L7 privacy fixes (approved by Kris 2026-12-10).

-- L4: data requests (delete / copy of my data). Customers delete themselves at once; provider requests wait for staff.
CREATE TABLE data_requests (
  id          serial PRIMARY KEY,
  user_id     integer REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL CHECK (kind IN ('delete','access')),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','refused')),
  who         text NOT NULL DEFAULT '',            -- name/company at the time, so staff know who asked after deletion
  note        text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now(),
  done_at     timestamptz,
  done_by     integer REFERENCES users(id) ON DELETE SET NULL
);
ALTER TABLE users ADD COLUMN deleted_at timestamptz;

-- L5: when the person agreed to get text messages (the sign-in code), shown at sign-up.
ALTER TABLE users ADD COLUMN sms_consent_at timestamptz;
