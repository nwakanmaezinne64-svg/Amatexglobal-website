import { json, isSameOrigin, findSessionMember, requireDatabase } from "../_lib/auth.js";

async function adminContext(request, env) {
  if (!isSameOrigin(request)) return { error: json({ error: "Request origin not allowed." }, 403) };
  let db;
  try { db = requireDatabase(env); } catch { return { error: json({ error: "Member database is unavailable." }, 503) }; }
  let member;
  try { member = await findSessionMember(request, db); } catch { return { error: json({ error: "Could not verify your session." }, 503) }; }
  if (!member) return { error: json({ error: "Please sign in." }, 401) };
  if (member.role !== "admin") return { error: json({ error: "Administrator access required." }, 403) };
  if (!env.CJ_API_KEY) return { error: json({ error: "CJ_API_KEY Production Secret is not configured." }, 503) };
  return { db, member };
}

async function getCjToken(apiKey) {
  const response = await fetch("https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || ![200, 0, undefined].includes(payload.code) || typeof payload.data?.accessToken !== "string") {
    throw new Error("CJ authentication failed. Check the API key in Cloudflare.");
  }
  return payload.data.accessToken;
}

export async function onRequestGet({ request, env }) {
  const context = await adminContext(request, env);
  if (context.error) return context.error;
  const url = new URL(request.url);
  const keyword = (url.searchParams.get("q") || "").trim().slice(0, 200);
  if (keyword.length < 2) return json({ products: [] });
  try {
    const token = await getCjToken(env.CJ_API_KEY);
    const cjUrl = new URL("https://developers.cjdropshipping.com/api2.0/v1/product/listV2");
    cjUrl.searchParams.set("page", "1");
    cjUrl.searchParams.set("size", "20");
    cjUrl.searchParams.set("keyWord", keyword);
    const response = await fetch(cjUrl, { headers: { "CJ-Access-Token": token } });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || ![200, 0, undefined].includes(payload.code) || payload.result === false) {
      return json({ error: "CJ product search could not be completed." }, 502);
    }
    const raw = payload.data;
    const rows = Array.isArray(raw) ? raw : (raw?.list || raw?.content || raw?.records || raw?.productList || []);
    const products = rows.slice(0, 20).map((p) => ({
      pid: String(p.pid || p.productId || p.id || ""),
      name: String(p.productNameEn || p.productName || p.name || "CJ product").slice(0, 180),
      image: String(p.productImage || p.productImg || p.image || p.bigImage || ""),
      supplierPrice: Number(p.sellPrice ?? p.productPrice ?? p.price ?? 0) || null,
      description: String(p.description || p.productDescription || "").slice(0, 1000)
    })).filter(p => p.pid);
    return json({ products });
  } catch (error) {
    return json({ error: error.message || "CJ product search failed." }, 502);
  }
}
