-- 017_1nf_lists: lists inside one cell become rows of their own (first normal form).
--   menu_items.allergens  -> menu_allergens (menu_id, allergen)
--   menu_items.dietary    -> menu_dietary   (menu_id, tag)
--   promo_codes.channels  -> promo_channels (promo_id, channel)
-- Copies the existing values, then drops the old array columns. Safe to re-run.
BEGIN;

CREATE TABLE IF NOT EXISTS menu_allergens (
    menu_id  INT         NOT NULL REFERENCES menu_items ON DELETE CASCADE,
    allergen VARCHAR(12) NOT NULL CHECK (allergen IN ('gluten','dairy','nuts','egg','soy','fish','shellfish','sesame')),
    PRIMARY KEY (menu_id, allergen)
);
CREATE INDEX IF NOT EXISTS menu_allergens_allergen_idx ON menu_allergens (allergen);

CREATE TABLE IF NOT EXISTS menu_dietary (
    menu_id INT         NOT NULL REFERENCES menu_items ON DELETE CASCADE,
    tag     VARCHAR(12) NOT NULL CHECK (tag IN ('vegetarian','vegan','spicy','halal')),
    PRIMARY KEY (menu_id, tag)
);
CREATE INDEX IF NOT EXISTS menu_dietary_tag_idx ON menu_dietary (tag);

CREATE TABLE IF NOT EXISTS promo_channels (
    promo_id INT         NOT NULL REFERENCES promo_codes ON DELETE CASCADE,
    channel  VARCHAR(10) NOT NULL CHECK (channel IN ('dine_in','pickup','delivery')),
    PRIMARY KEY (promo_id, channel)
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'menu_items' AND column_name = 'allergens') THEN
        INSERT INTO menu_allergens (menu_id, allergen)
        SELECT menu_id, unnest(allergens) FROM menu_items ON CONFLICT DO NOTHING;
        ALTER TABLE menu_items DROP COLUMN allergens;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'menu_items' AND column_name = 'dietary') THEN
        INSERT INTO menu_dietary (menu_id, tag)
        SELECT menu_id, unnest(dietary) FROM menu_items ON CONFLICT DO NOTHING;
        ALTER TABLE menu_items DROP COLUMN dietary;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'promo_codes' AND column_name = 'channels') THEN
        INSERT INTO promo_channels (promo_id, channel)
        SELECT promo_id, unnest(channels) FROM promo_codes ON CONFLICT DO NOTHING;
        ALTER TABLE promo_codes DROP COLUMN channels;
    END IF;
END $$;

COMMIT;
