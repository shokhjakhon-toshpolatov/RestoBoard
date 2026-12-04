-- When the courier picked a delivery up: lets the guest's "minutes left" count down on the road.
-- Re-runnable on a live DB:  psql -d cafe -f backend/sql/migrations/013_dispatched_at.sql

ALTER TABLE orders ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ;
