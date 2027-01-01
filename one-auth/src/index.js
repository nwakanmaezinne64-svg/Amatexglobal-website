import { handleMarketRequest } from "./market.js";
import { handleStaffRequest } from "./staff.js";
import { handleDropshipRequest, requireAdmin, cjGet, cjPost } from "./dropship.js";
import { runAutomation } from "./automation.js";
import { guardApi,handleSecurity } from "./security.js";

const SESSION_SECONDS = 60 * 60 * 24 * 30;
const TX_SECONDS = 10 * 60;
const COOKIE_TX = "one_google_tx";
const COOKIE_SESSION = "__Host-one_session";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}
function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > -1 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
function cookie(name, value, options = {}) {
  const bits = [`${name}=${value}`, "Path=" + (options.path || "/"), "Secure", "HttpOnly", "SameSite=Lax"];
  if (options.maxAge !== undefined) bits.push("Max-Age=" + options.maxAge);
  return bits.join("; ");
}
function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return b64url(data);
}
async function sha256(value) {
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
function sameOrigin(request, env) {
  const origin = request.headers.get("Origin");
  return !origin || origin === (env.APP_ORIGIN || new URL(request.url).origin);
}
function redirect(url, extraHeaders = {}) {
  const headers = new Headers({ Location: url, "Cache-Control": "no-store" });
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (Array.isArray(value)) value.forEach(item => headers.append(name, item));
    else headers.set(name, value);
  }
  return new Response(null, { status: 302, headers });
}
function safeReturn(env) { return (env.APP_ORIGIN || "https://amatexglobal.com").replace(/\/$/, "") + "/one/"; }

export default {
  async scheduled(controller,env,ctx){ctx.waitUntil(runAutomation(env,Date.now(),{cjGet,cjPost}));},
  async fetch(request, env) {
    return guardApi(request,env,()=>route(request,env));
  }
};
async function route(request,env){
    const url = new URL(request.url);
    if (url.pathname === "/api/dropship/admin/security") return handleSecurity(request,env,requireAdmin);
    if (url.pathname.startsWith("/api/market/")) return handleMarketRequest(request, env, url);
    if (url.pathname.startsWith("/api/dropship/")) return handleDropshipRequest(request, env, url);
    if (url.pathname === "/api/staff/roles") return handleStaffRequest(request, env, url);
    if (!url.pathname.startsWith("/api/auth/")) return json({ error: "not_found" }, 404);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": env.APP_ORIGIN || url.origin,
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }});
    if (!env.DB) return json({ error: "database_not_configured" }, 503);
    if (url.pathname === "/api/auth/config" && request.method === "GET") {
      return json({ googleEnabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.APP_ORIGIN) });
    }
    if (url.pathname === "/api/auth/google/start" && request.method === "GET") {
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.APP_ORIGIN) {
        return redirect(safeReturn(env) + "?signin=setup_required");
      }
      const state = randomToken();
      const nonce = randomToken();
      const stateHash = await sha256(state);
      await env.DB.prepare(
        "INSERT INTO oauth_transactions (state_hash, nonce, expires_at, created_at) VALUES (?, ?, ?, ?)"
      ).bind(stateHash, nonce, Math.floor(Date.now()/1000) + TX_SECONDS, Math.floor(Date.now()/1000)).run();
      const callback = env.APP_ORIGIN.replace(/\/$/, "") + "/api/auth/google/callback";
      const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      auth.search = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: callback,
        response_type: "code",
        scope: "openid email profile",
        state,
        nonce,
        prompt: "select_account"
      }).toString();
      return redirect(auth.toString(), { "Set-Cookie": cookie(COOKIE_TX, state, { path: "/api/auth/google", maxAge: TX_SECONDS }) });
    }
    if (url.pathname === "/api/auth/google/callback" && request.method === "GET") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const txCookie = cookieValue(request, COOKIE_TX);
      if (!code || !state || !txCookie || state !== txCookie) return redirect(safeReturn(env) + "?signin=state_error", {
        "Set-Cookie": cookie(COOKIE_TX, "", { path: "/api/auth/google", maxAge: 0 })
      });
      const stateHash = await sha256(state);
      const tx = await env.DB.prepare(
        "SELECT nonce, expires_at FROM oauth_transactions WHERE state_hash = ?"
      ).bind(stateHash).first();
      await env.DB.prepare("DELETE FROM oauth_transactions WHERE state_hash = ?").bind(stateHash).run();
      if (!tx || tx.expires_at < Math.floor(Date.now()/1000)) return redirect(safeReturn(env) + "?signin=expired");
      const callback = env.APP_ORIGIN.replace(/\/$/, "") + "/api/auth/google/callback";
      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: callback,
          grant_type: "authorization_code"
        })
      });
      if (!tokenResponse.ok) return redirect(safeReturn(env) + "?signin=google_exchange_failed");
      const tokens = await tokenResponse.json();
      if (!tokens.id_token) return redirect(safeReturn(env) + "?signin=missing_identity_token");
      const verifyResponse = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(tokens.id_token));
      if (!verifyResponse.ok) return redirect(safeReturn(env) + "?signin=google_validation_failed");
      const identity = await verifyResponse.json();
      const issuerOk = ["accounts.google.com", "https://accounts.google.com"].includes(identity.iss);
      const valid = issuerOk && identity.aud === env.GOOGLE_CLIENT_ID &&
        Number(identity.exp) > Math.floor(Date.now()/1000) &&
        identity.nonce === tx.nonce &&
        identity.email_verified === "true" &&
        typeof identity.sub === "string" && typeof identity.email === "string";
      if (!valid) return redirect(safeReturn(env) + "?signin=identity_rejected");
      const now = Math.floor(Date.now()/1000);
      const userId = crypto.randomUUID();
      await env.DB.prepare(
        "INSERT INTO users (id, email, display_name, avatar_url, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET display_name = excluded.display_name, avatar_url = excluded.avatar_url, email_verified_at = COALESCE(users.email_verified_at, excluded.email_verified_at), updated_at = excluded.updated_at"
      ).bind(userId, identity.email.toLowerCase(), identity.name || null, identity.picture || null, now, now, now).run();
      const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(identity.email.toLowerCase()).first();
      await env.DB.prepare(
        "INSERT INTO oauth_identities (provider, provider_subject, user_id, created_at) VALUES ('google', ?, ?, ?) ON CONFLICT(provider, provider_subject) DO UPDATE SET user_id = excluded.user_id"
      ).bind(identity.sub, user.id, now).run();
      const session = randomToken(32);
      await env.DB.prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
      ).bind(await sha256(session), user.id, now + SESSION_SECONDS, now).run();
      return redirect(safeReturn(env) + "?signin=success", {
        "Set-Cookie": [
          cookie(COOKIE_SESSION, session, { maxAge: SESSION_SECONDS }),
          cookie(COOKIE_TX, "", { path: "/api/auth/google", maxAge: 0 })
        ]
      });
    }
    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const token = cookieValue(request, COOKIE_SESSION);
      if (!token) return json({ authenticated: false });
      const row = await env.DB.prepare(
        "SELECT u.id, u.email, u.display_name AS name, u.avatar_url FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL AND u.status='active'"
      ).bind(await sha256(token), Math.floor(Date.now()/1000)).first();
      return row ? json({ authenticated: true, user: row }) : json({ authenticated: false });
    }
    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      if (!sameOrigin(request, env)) return json({ error: "origin_rejected" }, 403);
      const token = cookieValue(request, COOKIE_SESSION);
      if (token) await env.DB.prepare("UPDATE sessions SET revoked_at=? WHERE token_hash=?").bind(Math.floor(Date.now()/1000), await sha256(token)).run();
      return json({ ok: true }, 200, { "Set-Cookie": cookie(COOKIE_SESSION, "", { maxAge: 0 }) });
    }
    return json({ error: "not_found" }, 404);
}
