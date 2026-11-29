-- QR table orders: pay when ordering, and only from inside the restaurant.
-- latitude / longitude: where the restaurant is (set in Settings). While unset, the location check is off.
ALTER TABLE cafe_settings ADD COLUMN IF NOT EXISTS latitude  DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90);
ALTER TABLE cafe_settings ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180);
ALTER TABLE cafe_settings ADD COLUMN IF NOT EXISTS dine_in_radius_m INT NOT NULL DEFAULT 150 CHECK (dine_in_radius_m BETWEEN 30 AND 2000);
ALTER TABLE cafe_settings ADD COLUMN IF NOT EXISTS dine_in_prepay BOOLEAN NOT NULL DEFAULT TRUE;
DO $$ BEGIN
  ALTER TABLE cafe_settings ADD CONSTRAINT cafe_location_pair CHECK ((latitude IS NULL) = (longitude IS NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
