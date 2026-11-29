-- Category icon shown on the customer menu chips. NULL = picked automatically from the name.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS icon VARCHAR(20) CHECK (icon ~ '^[a-z]{2,20}$');
