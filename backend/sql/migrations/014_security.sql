-- Security hardening: revocable sessions, one-use-per-customer promo codes, delivery hand-over codes.
-- Re-runnable on a live DB:  psql -d cafe -f backend/sql/migrations/014_security.sql

ALTER TABLE users       ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS once_per_customer BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE orders      ADD COLUMN IF NOT EXISTS delivery_code VARCHAR(4) CHECK (delivery_code ~ '^[0-9]{4}$');

CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti        VARCHAR(64) PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL
);

