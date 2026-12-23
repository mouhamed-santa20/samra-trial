-- review fixes (block 1-4)
ALTER TABLE colors ADD COLUMN code TEXT;
ALTER TABLE orders ADD COLUMN phone_alt TEXT;
ALTER TABLE orders ADD COLUMN utm_content TEXT;
ALTER TABLE orders ADD COLUMN utm_term TEXT;
ALTER TABLE orders ADD COLUMN payment_receipt_path TEXT;
ALTER TABLE orders ADD COLUMN payment_receipt_at TEXT;
CREATE TABLE IF NOT EXISTS governorate_areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  governorate_id INTEGER NOT NULL REFERENCES governorates(id) ON DELETE CASCADE,
  name_ar TEXT NOT NULL,
  UNIQUE(governorate_id, name_ar)
);
UPDATE colors SET code = 'NVY' WHERE name_ar = 'كحلي' AND code IS NULL;
UPDATE colors SET code = 'BLK' WHERE name_ar = 'أسود' AND code IS NULL;
UPDATE colors SET code = 'BGE' WHERE name_ar = 'بيج' AND code IS NULL;
UPDATE colors SET code = 'GRY' WHERE name_ar = 'رمادي' AND code IS NULL;
UPDATE colors SET code = 'OLV' WHERE name_ar = 'أخضر غامق' AND code IS NULL;
UPDATE colors SET code = 'WHT' WHERE name_ar = 'أبيض' AND code IS NULL;
UPDATE colors SET code = 'BRN' WHERE name_ar = 'بني' AND code IS NULL;
INSERT OR IGNORE INTO governorate_areas (governorate_id, name_ar) SELECT id, name_ar FROM governorates;
