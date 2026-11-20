-- 003_ai_key: Anthropic API key set from the app. Safe to re-run.
--   psql -d cafe -f sql/migrations/003_ai_key.sql
ALTER TABLE cafe_settings ADD COLUMN IF NOT EXISTS anthropic_api_key TEXT;
