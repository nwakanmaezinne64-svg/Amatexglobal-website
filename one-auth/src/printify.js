// Official Printify REST v1, read-only supplier access. Staged locally in D1;
// never writes to Printify, creates orders, or inserts into the CJ checkout catalogue.
const ORIGIN = "https://amatexglobal.com";
const ROUTE = "/api/dropship/admin/printify/";
const BASE = "https://api.printify.com/v1";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: {
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"
}});
class PrintifyError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
const reject = (message, status) => { throw new PrintifyError(message, status); };
const clean = (value, max = 200) => typeof value === "string" ? value.trim().slice(0, max) : "";
const identifier = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const positiveInt = value => Number.isSafeInteger(value) && value > 0;
const cents = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000000 ? value : null;
function shopId(value) {
  const s = String(value ?? "");
  if (!/^[1-9]\d{0,14}$/.test(s) || !positiveInt(Number(s))) reject("Select a valid Printify shop.");
  return Number(s);
}
function pageNumber(value) {
  const s = value || "1";
  if (!/^[1-9]\d{0,3}$/.test(s)) reject("Invalid product page.");
  return Number(s);
}
function mockup(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "images.printify.com" && !u.username && !u.password && !u.port && u.href.length <= 2000 ? u.href : null;
  } catch { return null; }
}
export function isPrintifyRoute(path) { return path.startsWith(ROUTE); }
async function printifyGet(env, path) {
  const token = env.PRINTIFY_API_TOKEN;
  if (typeof token !== "string" || !token.trim()) reject("Printify is not configured. Add the read-only PRINTIFY_API_TOKEN secret to the store backend.", 503);
  let response;
  try {
    response = await fetch(BASE + path, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + token, Accept: "application/json", "User-Agent": "AmatexGlobalStore" }
    });
  } catch { reject("Printify could not be reached. Try again later.", 502); }
  if ([401, 403].includes(response.status)) reject("Printify rejected authentication or permissions. Check the token and shops.read / products.read scopes.", 502);
  if (response.status === 404) reject("Printify could not find this shop or product.", 404);
  if (response.status === 429) reject("Printify's rate limit was reached. Wait before retrying.", 429);
  if (!response.ok) reject("Printify did not accept the request. Try again later.", 502);
  try { return await response.json(); } catch { reject("Printify returned an invalid response.", 502); }
}
function normalizeShop(raw) {
  if (!raw || !positiveInt(raw.id) || !clean(raw.title)) return null;
  return { id: raw.id, title: clean(raw.title), salesChannel: clean(raw.sales_channel, 80) || "Not reported" };
}
export function normalizeProduct(raw, requestedShop) {
  if (!raw || !identifier(raw.id) || !clean(raw.title) || raw.shop_id !== requestedShop ||
      !positiveInt(raw.blueprint_id) || !positiveInt(raw.print_provider_id) || !Array.isArray(raw.variants)) return null;
  const variants = [];
  // Keep the complete variant set. If Printify ever returns an unexpected giant
  // or malformed product, fail closed instead of silently dropping options.
  if (raw.variants.length > 500) return null;
  const used = new Set();
  for (const v of raw.variants) {
    if (!v || !positiveInt(v.id) || used.has(v.id) || !clean(v.title) ||
        typeof v.is_enabled !== "boolean" || typeof v.is_available !== "boolean") return null;
    used.add(v.id);
    variants.push({ id: v.id, title: clean(v.title), sku: clean(v.sku, 100), costMinor: cents(v.cost), printifyPriceMinor: cents(v.price),
      enabled: v.is_enabled, available: v.is_available });
  }
  if (!variants.length) return null;
  const images = (Array.isArray(raw.images) ? raw.images : []).map(img => ({ url: mockup(img?.src), isDefault: img?.is_default === true })).filter(img => img.url);
  const image = images.find(img => img.isDefault)?.url || images[0]?.url || null;
  return {
    id: raw.id, shopId: requestedShop, title: clean(raw.title), description: clean(raw.description, 8000),
    blueprintId: raw.blueprint_id, printProviderId: raw.print_provider_id, image,
    variants, enabledCount: variants.filter(v => v.enabled).length,
    availableCount: variants.filter(v => v.enabled && v.available).length,
    sourceVisible: raw.visible === true,
    sourceUpdatedAt: clean(raw.updated_at, 64)
  };
}
const CREATE = `CREATE TABLE IF NOT EXISTS printify_store_drafts (
  id TEXT PRIMARY KEY, shop_id INTEGER NOT NULL, printify_product_id TEXT NOT NULL,
  title TEXT NOT NULL, image_url TEXT, product_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status='draft'), imported_by TEXT NOT NULL, imported_at INTEGER NOT NULL,
  UNIQUE(shop_id, printify_product_id)
)`;
async function ensureTable(db) {
  if (!db) reject("Printify draft storage is not configured.", 503);
  await db.prepare(CREATE).run();
}
async function parseBody(request) {
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) reject("JSON required.", 415);
  if (Number(request.headers.get("Content-Length")) > 2048) reject("Request too large.", 413);
  const raw = await request.text();
  if (raw.length > 2048) reject("Request too large.", 413);
  let b; try { b = JSON.parse(raw); } catch { reject("Invalid JSON."); }
  if (!b || typeof b !== "object" || Array.isArray(b)) reject("Invalid request.");
  return b;
}
function draftRow(row) {
  return { id: row.id, status: row.status, importedAt: row.imported_at, product: JSON.parse(row.product_json) };
}
export async function handlePrintifyRequest(request, env, url, requireAdmin) {
  try {
    const action = url.pathname.slice(ROUTE.length);
    const method = request.method;
    if (url.origin !== ORIGIN) reject("Open the Printify administrator page on amatexglobal.com.", 403);
    if (!["GET", "POST"].includes(method)) reject("Method not allowed.", 405);
    if (method === "POST" && request.headers.get("Origin") !== ORIGIN) reject("Request origin not allowed.", 403);
    const admin = await requireAdmin(request, env);
    if (!admin) reject("Sign in with the authorized AmatexGlobal administrator account.", 401);
    if (action === "shops" && method === "GET") {
      const raw = await printifyGet(env, "/shops.json");
      if (!Array.isArray(raw)) reject("Printify returned an unexpected shop list.", 502);
      const shops = raw.map(normalizeShop).filter(Boolean);
      if (shops.length !== raw.length) reject("Printify returned incomplete shop data.", 502);
      return json({ ok: true, connected: true, shops });
    }
    if (action === "products" && method === "GET") {
      const id = shopId(url.searchParams.get("shopId")), page = pageNumber(url.searchParams.get("page"));
      const result = await printifyGet(env, "/shops/" + id + "/products.json?limit=12&page=" + page);
      if (!Array.isArray(result?.data) || result.current_page !== page || !positiveInt(result.last_page)) reject("Printify returned unexpected product list data.", 502);
      const products = result.data.map(raw => normalizeProduct(raw, id)).filter(Boolean);
      return json({ok:true, products, page, lastPage:result.last_page, skipped:result.data.length-products.length});
    }
    if (action === "drafts" && method === "GET") {
      await ensureTable(env.DB);
      const r = await env.DB.prepare("SELECT id,status,product_json,imported_at FROM printify_store_drafts ORDER BY imported_at DESC LIMIT 200").all();
      return json({ok:true,drafts:(r.results||[]).map(draftRow)});
    }
    if (action === "drafts" && method === "POST") {
      const b = await parseBody(request), id = shopId(b.shopId);
      if (!identifier(b.productId) || b.confirmRights !== true) reject("Select a Printify product and confirm your right to use its artwork and mockup images.");
      await ensureTable(env.DB);
      // Refetch the authoritative product; ignore client-supplied title, cost or availability.
      const raw = await printifyGet(env, "/shops/" + id + "/products/" + encodeURIComponent(b.productId) + ".json");
      const product = normalizeProduct(raw, id);
      if (!product || product.id !== b.productId) reject("Printify could not confirm complete product and variant details. Review it in Printify.", 409);
      if (!product.image) reject("A verified Printify mockup image is required. Review the product in Printify.", 409);
      const rowId = crypto.randomUUID();
      const result = await env.DB.prepare("INSERT INTO printify_store_drafts(id,shop_id,printify_product_id,title,image_url,product_json,status,imported_by,imported_at) VALUES(?,?,?,?,?,?,'draft',?,?) ON CONFLICT(shop_id,printify_product_id) DO NOTHING")
        .bind(rowId,id,product.id,product.title,product.image,JSON.stringify(product),admin.email,Date.now()).run();
      if (result.meta?.changes === 0) return json({ok:true,status:"draft",message:"Already imported; the existing draft was not changed."});
      if (result.meta?.changes !== 1) reject("The draft could not be confirmed.", 503);
      return json({ok:true,status:"draft",message:"Printify product imported as a private draft."},201);
    }
    reject("Printify endpoint not found.", 404);
  } catch (e) {
    if (e instanceof PrintifyError) return json({ok:false,error:e.message},e.status);
    return json({ok:false,error:"Printify integration or draft database unavailable. Try again later."},503);
  }
}
