-- Staff accounts: couriers (register with a phone number, approved by the manager), chefs (role 'kitchen'), managers/owners.
-- Orders get the courier who delivers them. Replaces the single "courier phone" setting.
-- Re-runnable on a live DB:  psql -d cafe -f backend/sql/migrations/011_staff.sql

ALTER TABLE users ADD COLUMN IF NOT EXISTS phone  VARCHAR(30);
ALTER TABLE users ADD COLUMN IF NOT EXISTS status VARCHAR(8) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'blocked'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'kitchen', 'courier', 'manager'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS courier_needs_phone;
ALTER TABLE users ADD CONSTRAINT courier_needs_phone CHECK (role <> 'courier' OR phone IS NOT NULL);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_id INT REFERENCES users ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS orders_courier_idx ON orders (courier_id, status) WHERE courier_id IS NOT NULL;

ALTER TABLE cafe_settings DROP COLUMN IF EXISTS courier_phone;
