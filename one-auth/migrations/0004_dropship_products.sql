CREATE TABLE IF NOT EXISTS dropship_products (
  id TEXT PRIMARY KEY,
  cj_product_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  sku TEXT,
  category TEXT,
  country_code TEXT,
  image_url TEXT NOT NULL,
  supplier_price REAL NOT NULL DEFAULT 0,
  price_minor INTEGER,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','archived')),
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dropship_products_status_updated_idx ON dropship_products(status, updated_at DESC);
