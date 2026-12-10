-- Batch 1 (approved by Kris 2026-12-10). Combined with main's handoff build (C1/C4, approved 2026-12-10):
-- pay links, insurance by type, fleet fields and the $0 pilot switch now come from 005_handoff.sql
-- (pay_links, provider_policies, users.dispatcher_*, subscriptions_enabled). What is left here is PR 2's own addition:
-- a request can point at a truck in the customer's Truck File.
ALTER TABLE requests ADD COLUMN IF NOT EXISTS customer_truck_id integer REFERENCES customer_trucks(id) ON DELETE SET NULL;
