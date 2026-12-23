-- SAMRA store · initial schema
-- money is stored in piastres (integer minor units) to avoid float errors
-- every table is managed from the admin panel; nothing catalog-related lives in code

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'orders' CHECK (role IN ('owner','admin','orders','content')),
  is_active     INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  csrf       TEXT NOT NULL,
  ip         TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE categories (
  id             INTEGER PRIMARY KEY,
  parent_id      INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  slug           TEXT NOT NULL UNIQUE,
  name_ar        TEXT NOT NULL,
  name_en        TEXT,
  description    TEXT,
  image          TEXT,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  is_active      INTEGER NOT NULL DEFAULT 1,
  show_in_menu   INTEGER NOT NULL DEFAULT 1,
  seo_title      TEXT,
  seo_description TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE products (
  id             INTEGER PRIMARY KEY,
  sku            TEXT UNIQUE,
  slug           TEXT NOT NULL UNIQUE,
  name_ar        TEXT NOT NULL,
  name_en        TEXT,
  short_desc     TEXT,
  description    TEXT,
  material       TEXT,
  care           TEXT,
  origin_country TEXT,
  category_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  price          INTEGER NOT NULL DEFAULT 0,        -- selling price, piastres
  compare_price  INTEGER,                            -- before-discount price
  cost_price     INTEGER NOT NULL DEFAULT 0,         -- purchase cost per piece
  is_active      INTEGER NOT NULL DEFAULT 1,
  is_featured    INTEGER NOT NULL DEFAULT 0,
  is_new         INTEGER NOT NULL DEFAULT 0,
  views_count    INTEGER NOT NULL DEFAULT 0,
  seo_title      TEXT,
  seo_description TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at     TEXT
);
CREATE INDEX idx_products_cat ON products(category_id);

CREATE TABLE product_images (
  id         INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  path       TEXT NOT NULL,
  alt        TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE colors (
  id         INTEGER PRIMARY KEY,
  name_ar    TEXT NOT NULL,
  name_en    TEXT,
  hex        TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sizes (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE product_variants (
  id              INTEGER PRIMARY KEY,
  product_id      INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  color_id        INTEGER REFERENCES colors(id) ON DELETE SET NULL,
  size_id         INTEGER REFERENCES sizes(id) ON DELETE SET NULL,
  sku             TEXT,
  stock_qty       INTEGER NOT NULL DEFAULT 0,
  reserved_qty    INTEGER NOT NULL DEFAULT 0,
  low_stock_alert INTEGER NOT NULL DEFAULT 2,
  price_override  INTEGER,
  cost_override   INTEGER,
  is_active       INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX idx_variant_unique ON product_variants(product_id, IFNULL(color_id,0), IFNULL(size_id,0));
CREATE INDEX idx_variant_product ON product_variants(product_id);

CREATE TABLE inventory_movements (
  id          INTEGER PRIMARY KEY,
  variant_id  INTEGER NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  delta       INTEGER NOT NULL,
  stock_after INTEGER NOT NULL,
  reason      TEXT NOT NULL,   -- manual | order_reserve | order_release | order_commit | return_restock
  ref_type    TEXT,
  ref_id      INTEGER,
  note        TEXT,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_mov_variant ON inventory_movements(variant_id, created_at);

CREATE TABLE governorates (
  id           INTEGER PRIMARY KEY,
  name_ar      TEXT NOT NULL,
  name_en      TEXT,
  shipping_cost INTEGER NOT NULL DEFAULT 0,
  delivery_days_min INTEGER NOT NULL DEFAULT 2,
  delivery_days_max INTEGER NOT NULL DEFAULT 4,
  is_active    INTEGER NOT NULL DEFAULT 1,
  sort_order   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE customers (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  phone        TEXT NOT NULL UNIQUE,
  email        TEXT,
  governorate_id INTEGER REFERENCES governorates(id) ON DELETE SET NULL,
  city         TEXT,
  address      TEXT,
  notes        TEXT,
  tag          TEXT,             -- new | repeat | vip | follow_up
  marketing_opt_in INTEGER NOT NULL DEFAULT 0,
  orders_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  total_spent  INTEGER NOT NULL DEFAULT 0,
  first_order_at TEXT,
  last_order_at  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE coupons (
  id              INTEGER PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,
  description     TEXT,
  type            TEXT NOT NULL CHECK (type IN ('percent','fixed','free_shipping')),
  value           INTEGER NOT NULL DEFAULT 0,   -- percent (1-100) or fixed piastres
  min_order_total INTEGER NOT NULL DEFAULT 0,
  max_discount    INTEGER,
  starts_at       TEXT,
  ends_at         TEXT,
  usage_limit     INTEGER,                      -- total redemptions allowed
  per_customer_limit INTEGER NOT NULL DEFAULT 1,
  first_order_only INTEGER NOT NULL DEFAULT 0,
  applies_to      TEXT NOT NULL DEFAULT 'all' CHECK (applies_to IN ('all','categories','products')),
  is_active       INTEGER NOT NULL DEFAULT 1,
  used_count      INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE coupon_targets (
  coupon_id   INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('category','product')),
  target_id   INTEGER NOT NULL,
  PRIMARY KEY (coupon_id, target_type, target_id)
);

CREATE TABLE orders (
  id             INTEGER PRIMARY KEY,
  order_number   TEXT NOT NULL UNIQUE,
  customer_id    INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'new',
  payment_method TEXT NOT NULL DEFAULT 'cod',
  subtotal       INTEGER NOT NULL DEFAULT 0,
  discount_total INTEGER NOT NULL DEFAULT 0,
  shipping_total INTEGER NOT NULL DEFAULT 0,   -- charged to customer
  shipping_cost_actual INTEGER NOT NULL DEFAULT 0, -- paid to courier
  total          INTEGER NOT NULL DEFAULT 0,
  coupon_id      INTEGER REFERENCES coupons(id) ON DELETE SET NULL,
  coupon_code    TEXT,
  customer_name  TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  governorate_id INTEGER REFERENCES governorates(id) ON DELETE SET NULL,
  governorate_name TEXT,
  city           TEXT,
  address        TEXT,
  notes_customer TEXT,
  notes_internal TEXT,
  shipping_company TEXT,
  tracking_number  TEXT,
  cancel_reason    TEXT,
  stock_state    TEXT NOT NULL DEFAULT 'none' CHECK (stock_state IN ('none','reserved','committed','released')),
  source         TEXT NOT NULL DEFAULT 'web',
  utm_source     TEXT,
  utm_medium     TEXT,
  utm_campaign   TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at   TEXT,
  shipped_at     TEXT,
  delivered_at   TEXT,
  cancelled_at   TEXT
);
CREATE INDEX idx_orders_status ON orders(status, created_at);
CREATE INDEX idx_orders_created ON orders(created_at);
CREATE INDEX idx_orders_customer ON orders(customer_id);

CREATE TABLE order_items (
  id           INTEGER PRIMARY KEY,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INTEGER REFERENCES products(id) ON DELETE SET NULL,
  variant_id   INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  variant_label TEXT,
  sku          TEXT,
  qty          INTEGER NOT NULL,
  unit_price   INTEGER NOT NULL,
  unit_cost    INTEGER NOT NULL DEFAULT 0,
  line_discount INTEGER NOT NULL DEFAULT 0,
  line_total   INTEGER NOT NULL
);
CREATE INDEX idx_items_order ON order_items(order_id);

CREATE TABLE order_status_history (
  id          INTEGER PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  note        TEXT,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name   TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_hist_order ON order_status_history(order_id, created_at);

CREATE TABLE coupon_redemptions (
  id          INTEGER PRIMARY KEY,
  coupon_id   INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  order_id    INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  amount      INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE reviews (
  id          INTEGER PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  order_id    INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  moderated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  moderated_at TEXT
);

CREATE TABLE pages (
  id         INTEGER PRIMARY KEY,
  slug       TEXT NOT NULL UNIQUE,
  title_ar   TEXT NOT NULL,
  body_html  TEXT,
  is_published INTEGER NOT NULL DEFAULT 1,
  seo_title  TEXT,
  seo_description TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  INTEGER,
  detail     TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
