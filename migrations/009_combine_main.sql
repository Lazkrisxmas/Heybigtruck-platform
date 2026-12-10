-- C1-C7 (approved by Kris 2026-12-10): combine PR 2 with the handoff build on main.
-- Cleans up databases that ran an early PR 2 build. On a fresh database every step is a no-op.

-- One language column: users.locale (main). Copy the free-tier answer over, then drop the old column.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='language') THEN
    UPDATE users SET locale = language WHERE language IN ('en','es') AND locale = 'en';
    ALTER TABLE users DROP COLUMN language;
  END IF;
END $$;

-- Insurance by type lives in provider_policies (main). Move any early PR 2 columns across, then drop them.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='providers' AND column_name='garagekeepers_file') THEN
    INSERT INTO provider_policies(provider_id, kind, file_id, expires_at)
      SELECT id, 'garagekeepers', garagekeepers_file, garagekeepers_expires_at FROM providers WHERE garagekeepers_file IS NOT NULL
      ON CONFLICT (provider_id, kind) DO NOTHING;
    INSERT INTO provider_policies(provider_id, kind, file_id, expires_at)
      SELECT id, 'on_hook', on_hook_file, on_hook_expires_at FROM providers WHERE on_hook_file IS NOT NULL
      ON CONFLICT (provider_id, kind) DO NOTHING;
    ALTER TABLE providers DROP COLUMN garagekeepers_file, DROP COLUMN garagekeepers_expires_at, DROP COLUMN on_hook_file, DROP COLUMN on_hook_expires_at;
  END IF;
END $$;

-- Dispatcher contact: main keeps phone and email apart.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='dispatcher_contact') THEN
    UPDATE users SET dispatcher_email = dispatcher_contact WHERE dispatcher_contact LIKE '%@%' AND dispatcher_email = '';
    UPDATE users SET dispatcher_phone = left(dispatcher_contact, 30) WHERE dispatcher_contact <> '' AND dispatcher_contact NOT LIKE '%@%' AND dispatcher_phone = '';
    ALTER TABLE users DROP COLUMN dispatcher_contact;
  END IF;
END $$;

-- One $0-pilot switch: subscriptions_enabled (main). The PR 2 switch is retired.
DELETE FROM app_settings WHERE key = 'pilot_free_plans';

-- C2: no FMCSA key lookup. Drop any stored lookup results (a demo result must never look real).
ALTER TABLE providers DROP COLUMN IF EXISTS fmcsa, DROP COLUMN IF EXISTS fmcsa_checked_at;

-- C5: the 90-day purge of the text log scans by date.
CREATE INDEX IF NOT EXISTS sms_log_created ON sms_log(created_at);
