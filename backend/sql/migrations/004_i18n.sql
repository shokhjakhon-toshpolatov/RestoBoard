-- 004_i18n: user language preference + translated data (uz / ru; English lives in the base tables). Safe to re-run.
--   psql -p 5434 -d cafe -f sql/migrations/004_i18n.sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale VARCHAR(2) CHECK (locale IN ('en', 'uz', 'ru'));

CREATE TABLE IF NOT EXISTS translations (
    entity    TEXT NOT NULL,                                    -- 'menu_item' | 'category' | 'ingredient'
    entity_id INT  NOT NULL,
    lang      TEXT NOT NULL CHECK (lang IN ('uz', 'ru')),
    field     TEXT NOT NULL,                                    -- 'name' | 'description'
    value     TEXT NOT NULL,
    PRIMARY KEY (entity, entity_id, lang, field)
);
