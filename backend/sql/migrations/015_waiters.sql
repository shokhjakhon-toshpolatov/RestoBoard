-- Waiters: a staff role with its own app; each table can belong to one waiter, who gets that table's calls.
-- Re-runnable on a live DB:  psql -d cafe -f backend/sql/migrations/015_waiters.sql

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'kitchen', 'courier', 'waiter', 'manager'));
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS waiter_id INT REFERENCES users ON DELETE SET NULL;
