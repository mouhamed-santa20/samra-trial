-- storefront: cart, order access tokens, payment handles
ALTER TABLE orders ADD COLUMN access_token TEXT;
ALTER TABLE orders ADD COLUMN payment_ref TEXT;

CREATE TABLE carts (
  id          INTEGER PRIMARY KEY,
  token       TEXT NOT NULL UNIQUE,
  coupon_code TEXT,
  governorate_id INTEGER REFERENCES governorates(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE cart_items (
  id         INTEGER PRIMARY KEY,
  cart_id    INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (cart_id, variant_id)
);
CREATE INDEX idx_cart_items ON cart_items(cart_id);
