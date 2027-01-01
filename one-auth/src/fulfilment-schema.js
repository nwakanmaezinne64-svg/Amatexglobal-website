// Shared private configuration and durable, at-most-once supplier submission queue.
export async function ensureFulfilment(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS cj_fulfilment_config (
    id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0,
    bridge_key TEXT NOT NULL, sandbox_id TEXT, sandbox_state TEXT NOT NULL DEFAULT 'not_tested',
    updated_at INTEGER NOT NULL DEFAULT 0
  )`).run();
  await db.prepare("INSERT OR IGNORE INTO cj_fulfilment_config(id,bridge_key) VALUES(1,lower(hex(randomblob(32))) )").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS cj_fulfilment_jobs (
    order_id TEXT PRIMARY KEY, plan_json TEXT NOT NULL, max_cost_minor INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'planned', reason TEXT NOT NULL DEFAULT '',
    supplier_id TEXT UNIQUE, supplier_cost_minor INTEGER, tracking TEXT,
    approved_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS cj_fulfilment_status ON cj_fulfilment_jobs(status,updated_at)").run();
}
