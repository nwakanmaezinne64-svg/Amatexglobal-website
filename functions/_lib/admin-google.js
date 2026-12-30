import { createSession, readCookie, randomToken } from "./auth.js";

const ORIGIN = "https://amatexglobal.com";
const CALLBACK = ORIGIN + "/api/admin-google/callback";
const SIGNIN = ORIGIN + "/admin/signin.html";
const COOKIE = "__Host-amatex_admin_google";
const MAX_AGE = 600;
const encoder = new TextEncoder();

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function decode(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Bad token encoding");
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
}
function txCookie(value, maxAge) {
  return COOKIE + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + maxAge;
}
function redirect(location, cookies = []) {
  const headers = new Headers({
    Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}
function fail(reason) {
  return redirect(SIGNIN + "?google=" + reason, [txCookie("", 0)]);
}
// Google OAuth client IDs are identifiers, not URLs. Accept an accidentally pasted HTTPS prefix only for a valid Google web client ID.
function googleClientId(env) {
  const value = String(env.GOOGLE_CLIENT_ID || "").trim().replace(/^https:\/\//i, "");
  return /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value) ? value : "";
}
function configured(env) { return Boolean(googleClientId(env) && env.GOOGLE_CLIENT_SECRET && env.DB); }
function parseTx(request) {
  const value = readCookie(request, COOKIE);
  if (!value || value.length > 220) return null;
  const pieces = value.split(".");
  if (pieces.length !== 4) return null;
  const [state, nonce, verifier, issued] = pieces;
  const now = Math.floor(Date.now() / 1000);
  if (![state, nonce, verifier].every(v => /^[A-Za-z0-9_-]{43}$/.test(v)) ||
      !/^\d{10}$/.test(issued) || Number(issued) > now || now - Number(issued) > MAX_AGE) return null;
  return { state, nonce, verifier };
}

export async function startGoogle({ request, env }) {
  if (new URL(request.url).origin !== ORIGIN) return redirect(ORIGIN + "/api/admin-google/start");
  if (!configured(env)) return fail("setup_required");
  const state = randomToken(32), nonce = randomToken(32), verifier = randomToken(32);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", encoder.encode(verifier)));
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: googleClientId(env), redirect_uri: CALLBACK,
    response_type: "code", scope: "openid email", state, nonce,
    code_challenge: challenge, code_challenge_method: "S256",
    prompt: "select_account", access_type: "online"
  }).toString();
  const tx = [state, nonce, verifier, Math.floor(Date.now() / 1000)].join(".");
  return redirect(auth.toString(), [txCookie(tx, MAX_AGE)]);
}

export async function verifyGoogleToken(token, clientId, nonce) {
  if (typeof token !== "string" || token.length > 20000) throw new Error("Missing ID token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid ID token");
  const decoder = new TextDecoder("utf-8", {fatal:true});
  const header = JSON.parse(decoder.decode(decode(parts[0])));
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid || header.kid.length > 200) throw new Error("Invalid signing key");
  const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", {redirect:"error", signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error("Google public keys unavailable");
  const jwks = await response.json();
  const jwk = Array.isArray(jwks.keys) && jwks.keys.find(k => k.kid === header.kid && k.kty === "RSA" && (!k.alg || k.alg === "RS256") && (!k.use || k.use === "sig"));
  if (!jwk) throw new Error("Google signing key not found");
  const key = await crypto.subtle.importKey("jwk", jwk, {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"}, false, ["verify"]);
  if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decode(parts[2]), encoder.encode(parts[0] + "." + parts[1]))) throw new Error("Invalid token signature");
  const claims = JSON.parse(decoder.decode(decode(parts[1])));
  const now = Math.floor(Date.now() / 1000);
  if (!["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
      claims.aud !== clientId || (claims.azp != null && claims.azp !== clientId) ||
      typeof claims.exp !== "number" || claims.exp <= now ||
      typeof claims.iat !== "number" || claims.iat > now + 60 || claims.iat < now - MAX_AGE - 60 ||
      claims.nonce !== nonce || typeof claims.sub !== "string" || !claims.sub ||
      claims.email_verified !== true || typeof claims.email !== "string" || claims.email.length > 254) throw new Error("Invalid Google identity claims");
  const email = claims.email.trim().toLowerCase();
  // Existing administrator accounts use Gmail. Never link an unverified or third-party email.
  if (!/^[^\s@]+@gmail\.com$/.test(email)) throw new Error("Gmail identity required");
  return email;
}

export async function finishGoogle({ request, env }) {
  const url = new URL(request.url);
  if (url.origin !== ORIGIN || !configured(env)) return fail("setup_required");
  let tx;
  try { tx = parseTx(request); } catch { return fail("expired"); }
  if (!tx || url.searchParams.get("state") !== tx.state) return fail("expired");
  if (url.searchParams.get("error")) return fail("cancelled");
  const code = url.searchParams.get("code");
  if (!code || code.length > 4096) return fail("expired");
  let email;
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method:"POST", redirect:"error", headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({
        code, client_id:googleClientId(env), client_secret:env.GOOGLE_CLIENT_SECRET,
        redirect_uri:CALLBACK, grant_type:"authorization_code", code_verifier:tx.verifier
      }), signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) return fail("exchange_failed");
    const tokens = await response.json();
    email = await verifyGoogleToken(tokens.id_token, googleClientId(env), tx.nonce);
  } catch { return fail("identity_failed"); }

  try {
    const member = await env.DB.prepare(
      "SELECT id FROM members WHERE email = ? COLLATE NOCASE AND role = 'admin' AND status = 'active' LIMIT 1"
    ).bind(email).first();
    if (!member) return fail("not_admin");
    const session = await createSession(env.DB, member.id);
    return redirect(ORIGIN + "/payments/admin.html", [txCookie("", 0), session.cookie]);
  } catch { return fail("database_error"); }
}
