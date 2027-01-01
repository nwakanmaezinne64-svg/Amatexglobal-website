// Additive shared schema: the Pages payment service and store Worker use the
// same order database. Do not store card data or PayPal access tokens.
export async function ensureLiveTables(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS cj_live_config (
    id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0, merchant_id TEXT NOT NULL,
    enabled_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, enabled_by TEXT NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS cj_live_addresses (
    order_id TEXT PRIMARY KEY, member_id TEXT NOT NULL, revision TEXT NOT NULL, address_json TEXT NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS cj_live_payments (
    order_id TEXT PRIMARY KEY, member_id TEXT NOT NULL, merchant_id TEXT NOT NULL, address_json TEXT NOT NULL,
    merchandise_minor INTEGER NOT NULL, shipping_minor INTEGER NOT NULL, tax_minor INTEGER NOT NULL, duty_minor INTEGER NOT NULL,
    total_minor INTEGER NOT NULL CHECK(total_minor>0), variant_notes TEXT NOT NULL, shipping_service TEXT NOT NULL, delivery_estimate TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'quoted' CHECK(status IN ('quoted','creating','created','capturing','paid','review','closed')),
    quoted_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, quoted_by TEXT NOT NULL,
    create_started_at INTEGER, create_attempt_at INTEGER, capture_started_at INTEGER, capture_attempt_at INTEGER,
    paypal_order_id TEXT UNIQUE, approval_url TEXT, capture_id TEXT UNIQUE,
    paypal_status TEXT, verified_at INTEGER, paid_at INTEGER
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cj_live_payments_member ON cj_live_payments(member_id,quoted_at)").run();
}
