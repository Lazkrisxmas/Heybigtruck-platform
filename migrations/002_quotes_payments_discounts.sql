-- V3 in-app job payment, V21a provider quotes, V20 provider-funded discounts, V21b platform markup / convenience fee.
-- Money is stored in cents. Pricing on every quote is a snapshot, so later admin changes never alter a quote already sent.

-- Tick box per provider: does this business honor customer-side discounts?
ALTER TABLE providers ADD COLUMN accepts_customer_discounts boolean NOT NULL DEFAULT false;

-- Discounts are set by admin, shown to customers, and paid for by the provider (taken off the provider payout).
CREATE TABLE discounts (
  id           serial PRIMARY KEY,
  scope        text NOT NULL CHECK (scope IN ('provider','customer')),
  provider_id  integer REFERENCES providers(id) ON DELETE CASCADE,
  customer_id  integer REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('percent','amount')),
  percent      numeric(5,2) CHECK (percent > 0 AND percent <= 90),
  amount_cents integer CHECK (amount_cents > 0),
  services     text[] NOT NULL DEFAULT '{}',          -- empty = all services
  label        text NOT NULL DEFAULT '',
  note         text NOT NULL DEFAULT '',              -- what was negotiated (admin only)
  starts_at    timestamptz,
  ends_at      timestamptz,
  active       boolean NOT NULL DEFAULT true,
  created_by   integer REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (scope <> 'provider' OR provider_id IS NOT NULL),
  CHECK (scope <> 'customer' OR customer_id IS NOT NULL),
  CHECK ((kind = 'percent' AND percent IS NOT NULL AND amount_cents IS NULL) OR (kind = 'amount' AND amount_cents IS NOT NULL AND percent IS NULL)),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX discounts_provider ON discounts(provider_id) WHERE active;
CREATE INDEX discounts_customer ON discounts(customer_id) WHERE active;

-- Platform markup (% of the provider's quote, before any discount) plus a flat convenience fee.
-- The most specific active rule wins: provider > service > global.
CREATE TABLE markup_rules (
  id          serial PRIMARY KEY,
  scope       text NOT NULL CHECK (scope IN ('global','service','provider')),
  service     text,
  provider_id integer REFERENCES providers(id) ON DELETE CASCADE,
  percent     numeric(5,2) NOT NULL DEFAULT 0 CHECK (percent >= 0 AND percent <= 50),
  fee_cents   integer NOT NULL DEFAULT 0 CHECK (fee_cents >= 0 AND fee_cents <= 100000),
  note        text NOT NULL DEFAULT '',
  active      boolean NOT NULL DEFAULT true,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (scope <> 'service' OR service IS NOT NULL),
  CHECK (scope <> 'provider' OR provider_id IS NOT NULL)
);
CREATE UNIQUE INDEX markup_one_global ON markup_rules((1)) WHERE scope='global' AND active;
CREATE UNIQUE INDEX markup_one_service ON markup_rules(service) WHERE scope='service' AND active;
CREATE UNIQUE INDEX markup_one_provider ON markup_rules(provider_id) WHERE scope='provider' AND active;

CREATE TABLE quotes (
  id                    serial PRIMARY KEY,
  request_id            integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  provider_id           integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  created_by            integer REFERENCES users(id) ON DELETE SET NULL,
  quote_cents           integer NOT NULL CHECK (quote_cents > 0 AND quote_cents <= 10000000),
  note                  text NOT NULL DEFAULT '',
  markup_percent        numeric(5,2) NOT NULL,
  markup_cents          integer NOT NULL,
  fee_cents             integer NOT NULL,
  discount_cents        integer NOT NULL,
  discounts             jsonb NOT NULL DEFAULT '[]',   -- snapshot: [{id, scope, label, cents}]
  total_cents           integer NOT NULL CHECK (total_cents >= 0),
  provider_payout_cents integer NOT NULL CHECK (provider_payout_cents >= 0),
  platform_cents        integer NOT NULL,
  status                text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','paid','declined','replaced')),
  decided_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quotes_request ON quotes(request_id, created_at DESC);
CREATE UNIQUE INDEX quotes_one_open ON quotes(request_id) WHERE status = 'sent';
CREATE UNIQUE INDEX quotes_one_paid ON quotes(request_id) WHERE status = 'paid';

CREATE TABLE payments (
  id                    serial PRIMARY KEY,
  request_id            integer NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE,
  quote_id              integer NOT NULL UNIQUE REFERENCES quotes(id) ON DELETE CASCADE,
  customer_id           integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id           integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  total_cents           integer NOT NULL,
  provider_payout_cents integer NOT NULL,
  platform_cents        integer NOT NULL,
  discount_cents        integer NOT NULL,
  method                text NOT NULL DEFAULT 'card' CHECK (method = 'card'),
  card_brand            text NOT NULL DEFAULT '',
  card_last4            text NOT NULL DEFAULT '' CHECK (card_last4 ~ '^[0-9]{0,4}$'),
  simulated             boolean NOT NULL DEFAULT true,
  status                text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','refunded')),
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_provider ON payments(provider_id, created_at DESC);
