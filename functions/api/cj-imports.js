import { json, isSameOrigin, findSessionMember, requireDatabase } from "../_lib/auth.js";

async function getAdmin(request, env) {
  if (!isSameOrigin(request)) return { error: json({ error: "Request origin not allowed." }, 403) };
  let db;
  try { db = requireDatabase(env); } catch { return { error: json({ error: "Member database is unavailable. Apply migration 0002 first." }, 503) }; }
  let member;
  try { member = await findSessionMember(request, db); } catch { return { error: json({ error: "Could not verify your session." }, 503) }; }
  if (!member) return { error: json({ error: "Please sign in." }, 401) };
  if (member.role !== "admin") return { error: json({ error: "Administrator access required." }, 403) };
  return { db, member };
}

export async function onRequestGet({ request, env }) {
  const ctx = await getAdmin(request, env);
  if (ctx.error) return ctx.error;
  try {
    const result = await ctx.db.prepare(
      "SELECT id, cj_pid, product_name, product_image, supplier_price, selling_price, currency, status, created_at FROM cj_product_imports WHERE created_by = ? ORDER BY created_at DESC LIMIT 100"
    ).bind(ctx.member.id).all();
    return json({ imports: result.results || [] });
  } catch {
    return json({ error: "Product-import table is missing. Apply migrations/0002_cj_product_imports.sql to the Pages D1 database." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  const ctx = await getAdmin(request, env);
  if (ctx.error) return ctx.error;
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const pid = typeof body.pid === "string" ? body.pid.trim().slice(0, 100) : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 180) : "";
  const image = typeof body.image === "string" ? body.image.trim().slice(0, 1000) : "";
  const description = typeof body.description === "string" ? body.description.slice(0, 1000) : "";
  const supplierPrice = Number(body.supplierPrice);
  const sellingPrice = Number(body.sellingPrice);
  const currency = String(body.currency || "").toUpperCase();
  const allowed = ["USD", "GBP", "EUR", "NGN"];
  if (!pid || !name) return json({ error: "A CJ product ID and name are required." }, 400);
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0 || sellingPrice > 100000000) return json({ error: "Enter a valid selling price greater than zero." }, 400);
  if (!allowed.includes(currency)) return json({ error: "Choose USD, GBP, EUR or NGN." }, 400);
  if (!Number.isFinite(supplierPrice) || supplierPrice < 0) return json({ error: "Supplier price is unavailable; verify it in CJ before importing." }, 400);
  const source = JSON.stringify({ pid, name, image, description, supplierPrice });
  try {
    const id = crypto.randomUUID();
    await ctx.db.prepare(
      "INSERT INTO cj_product_imports (id, cj_pid, product_name, product_image, product_description, supplier_price, selling_price, currency, source_payload, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)"
    ).bind(id, pid, name, image || null, description || null, supplierPrice, sellingPrice, currency, source, ctx.member.id).run();
    return json({ saved: true, status: "pending", message: "Saved for your review. It is not published in the public store." }, 201);
  } catch (error) {
    const message = String(error?.message || "");
    if (/UNIQUE/i.test(message)) return json({ error: "This CJ product is already in your import list." }, 409);
    return json({ error: "Could not save this product. Confirm that migration 0002 has been applied." }, 503);
  }
}
