-- CJ product imports for AmatexGlobal Pages.
-- Apply this migration to the Pages project's D1 database before using /admin-products.html.
CREATE TABLE IF NOT EXISTS cj_product_imports (
  id TEXT PRIMARY KEY,
  cj_pid TEXT NOT NULL UNIQUE,
  product_name TEXT NOT NULL,
  product_image TEXT,
  product_description TEXT,
  supplier_price REAL,
  selling_price REAL NOT NULL CHECK (selling_price > 0),
  currency TEXT NOT NULL CHECK (currency IN ('USD','GBP','EUR','NGN')),
  source_payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_cj_product_imports_status ON cj_product_imports(status, created_at);
