-- Batch 1 (approved by Kris 2026-12-10): pilot scope, fair alerts, free provider plan,
-- insurance types, fleet fields and the dispatcher pay-link.

-- Free provider plan during the pilot: no subscription check, no plan caps on area or services.
INSERT INTO app_settings(key, value) VALUES ('pilot_free_plans', 'true') ON CONFLICT (key) DO NOTHING;

-- Insurance by type. The existing insurance_file is General Liability (every provider).
-- Garagekeepers covers a customer's truck in your care (repair, tires). On-hook covers a truck you tow.
ALTER TABLE providers ADD COLUMN garagekeepers_file integer REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE providers ADD COLUMN garagekeepers_expires_at date;
ALTER TABLE providers ADD COLUMN on_hook_file integer REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE providers ADD COLUMN on_hook_expires_at date;

-- Fleet fields on a request: which truck (from the Truck File) and the fleet's unit number.
ALTER TABLE requests ADD COLUMN customer_truck_id integer REFERENCES customer_trucks(id) ON DELETE SET NULL;
ALTER TABLE requests ADD COLUMN unit_number text NOT NULL DEFAULT '' CHECK (length(unit_number) <= 20);

-- Saved dispatcher / billing contact, to fill in the pay-link form.
ALTER TABLE users ADD COLUMN dispatcher_name text NOT NULL DEFAULT '' CHECK (length(dispatcher_name) <= 80);
ALTER TABLE users ADD COLUMN dispatcher_contact text NOT NULL DEFAULT '' CHECK (length(dispatcher_contact) <= 120);

-- Dispatcher pay-link: the driver sends the quote to whoever pays. Only a hash of the token is stored.
CREATE TABLE pay_links (
  id           serial PRIMARY KEY,
  token_hash   text NOT NULL UNIQUE,
  request_id   integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  quote_id     integer NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  created_by   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payer_name   text NOT NULL DEFAULT '' CHECK (length(payer_name) <= 80),
  payer_contact text NOT NULL DEFAULT '' CHECK (length(payer_contact) <= 120),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paid','revoked')),
  expires_at   timestamptz NOT NULL,
  opened_at    timestamptz,
  paid_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pay_links_one_active ON pay_links(request_id) WHERE status = 'active';

ALTER TABLE payments ADD COLUMN pay_link_id integer REFERENCES pay_links(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN payer_name text NOT NULL DEFAULT '';
