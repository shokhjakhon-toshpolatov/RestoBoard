-- Staff sign in with a username (waiter1, chef1); e-mail becomes optional when there is one.
-- Re-runnable on a live DB:  psql -d cafe -f backend/sql/migrations/016_usernames.sql

ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(30) UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$');
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_can_sign_in;
ALTER TABLE users ADD CONSTRAINT users_can_sign_in CHECK (email IS NOT NULL OR username IS NOT NULL);
