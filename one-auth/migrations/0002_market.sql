CREATE TABLE IF NOT EXISTS market_listings (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  country TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','EUR','GBP','NGN','LYD')),
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','removed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS market_listings_status_created_idx ON market_listings(status, created_at DESC);
CREATE INDEX IF NOT EXISTS market_listings_seller_idx ON market_listings(seller_id, created_at DESC);

CREATE TABLE IF NOT EXISTS market_orders (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES market_listings(id),
  buyer_id TEXT NOT NULL REFERENCES users(id),
  seller_id TEXT NOT NULL REFERENCES users(id),
  listing_title TEXT NOT NULL,
  unit_price_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','preparing','shipped','delivered','cancelled')),
  tracking_carrier TEXT,
  tracking_reference TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS market_orders_buyer_idx ON market_orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS market_orders_seller_idx ON market_orders(seller_id, created_at DESC);

CREATE TABLE IF NOT EXISTS market_order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES market_orders(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS market_order_events_order_idx ON market_order_events(order_id, created_at ASC);
