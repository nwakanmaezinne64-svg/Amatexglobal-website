import { json, requireDatabase, findSessionMember } from "../../_lib/auth.js";

const enc = new TextEncoder();
function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}
function base64urlText(value) { return b64url(enc.encode(value)); }
async function signLiveKitToken(apiKey, apiSecret, identity, room, canPublish) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64urlText(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64urlText(JSON.stringify({
    iss: apiKey, sub: identity, nbf: now - 5, iat: now, exp: now + 3600,
    video: { roomJoin: true, room, canPublish, canSubscribe: true, canPublishData: false }
  }));
  const input = header + "." + payload;
  const key = await crypto.subtle.importKey("raw", enc.encode(apiSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(input));
  return input + "." + b64url(new Uint8Array(signature));
}
function safeText(value, max) { return String(value || "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max); }

export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  let db;
  try { db = requireDatabase(env); } catch { return json({ error: "database_unavailable" }, 503); }
  let member;
  try { member = await findSessionMember(request, db); } catch { return json({ error: "session_check_failed" }, 503); }

  const url = new URL(request.url);
  if (request.method === "GET") {
    const sessionId = safeText(url.searchParams.get("session"), 80);
    if (sessionId) {
      const session = await db.prepare(
        "SELECT s.id,s.title,s.room_name,s.started_at,p.display_name FROM one_live_sessions s JOIN one_seller_profiles p ON p.member_id=s.seller_id WHERE s.id=? AND s.status='live' LIMIT 1"
      ).bind(sessionId).first();
      if (!session) return json({ error: "live_session_not_found" }, 404);
      const after = Math.max(0, Number(url.searchParams.get("after") || 0));
      const rows = await db.prepare(
        "SELECT c.id,c.message,c.created_at,m.full_name AS author FROM one_live_chat c JOIN members m ON m.id=c.member_id WHERE c.session_id=? AND c.status='visible' AND c.id>? ORDER BY c.id ASC LIMIT 60"
      ).bind(sessionId, after).all();
      return json({ session, messages: rows.results || [] });
    }
    const rows = await db.prepare(
      "SELECT s.id,s.title,s.started_at,p.display_name FROM one_live_sessions s JOIN one_seller_profiles p ON p.member_id=s.seller_id WHERE s.status='live' AND p.is_active=1 ORDER BY s.started_at DESC LIMIT 30"
    ).all();
    return json({ live: rows.results || [] });
  }

  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!member) return json({ error: "sign_in_required" }, 401);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "origin_rejected" }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const action = safeText(body.action, 24);

  if (action === "seller_profile") {
    const displayName = safeText(body.displayName || member.full_name, 80);
    if (displayName.length < 2) return json({ error: "seller_name_required" }, 400);
    await db.prepare(
      "INSERT INTO one_seller_profiles(member_id,display_name) VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET display_name=excluded.display_name,is_active=1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')"
    ).bind(member.id, displayName).run();
    return json({ success: true, seller: { displayName } }, 201);
  }

  if (action === "start") {
    const seller = await db.prepare("SELECT member_id,adult_verified FROM one_seller_profiles WHERE member_id=? AND is_active=1").bind(member.id).first();
    if (!seller) return json({ error: "seller_profile_required" }, 403);
    if (Number(seller.adult_verified) !== 1) return json({ error: "adult_seller_verification_required" }, 403);
    if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) return json({ error: "live_streaming_not_configured" }, 503);
    const title = safeText(body.title, 100);
    if (title.length < 3) return json({ error: "live_title_required" }, 400);
    const existing = await db.prepare("SELECT id FROM one_live_sessions WHERE seller_id=? AND status='live' LIMIT 1").bind(member.id).first();
    if (existing) return json({ error: "seller_already_live", sessionId: existing.id }, 409);
    const id = crypto.randomUUID();
    const room = "one-market-" + id.replace(/-/g, "");
    await db.prepare("INSERT INTO one_live_sessions(id,seller_id,room_name,title) VALUES(?,?,?,?)").bind(id, member.id, room, title).run();
    const token = await signLiveKitToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, "ONE-seller-" + member.id, room, true);
    return json({ success: true, sessionId: id, room, token, serverUrl: env.LIVEKIT_URL, role: "seller", expiresIn: 3600 }, 201);
  }

  if (action === "viewer_token") {
    if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) return json({ error: "live_streaming_not_configured" }, 503);
    const sessionId = safeText(body.sessionId, 80);
    const session = await db.prepare("SELECT room_name FROM one_live_sessions WHERE id=? AND status='live'").bind(sessionId).first();
    if (!session) return json({ error: "live_session_not_found" }, 404);
    const token = await signLiveKitToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, "ONE-viewer-" + crypto.randomUUID(), session.room_name, false);
    return json({ success: true, token, serverUrl: env.LIVEKIT_URL, role: "viewer", expiresIn: 3600 });
  }

  if (action === "end") {
    const sessionId = safeText(body.sessionId, 80);
    const result = await db.prepare("UPDATE one_live_sessions SET status='ended',ended_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND seller_id=? AND status='live'").bind(sessionId, member.id).run();
    return result.meta.changes ? json({ success: true }) : json({ error: "live_session_not_found" }, 404);
  }

  if (action === "message") {
    const sessionId = safeText(body.sessionId, 80);
    const message = safeText(body.message, 400);
    if (message.length < 1) return json({ error: "message_required" }, 400);
    const active = await db.prepare("SELECT id FROM one_live_sessions WHERE id=? AND status='live'").bind(sessionId).first();
    if (!active) return json({ error: "live_session_not_found" }, 404);
    const recent = await db.prepare("SELECT COUNT(*) AS n FROM one_live_chat WHERE member_id=? AND created_at >= datetime('now','-1 minute')").bind(member.id).first();
    if (Number(recent?.n || 0) >= 12) return json({ error: "chat_rate_limit" }, 429);
    const result = await db.prepare("INSERT INTO one_live_chat(session_id,member_id,message) VALUES(?,?,?)").bind(sessionId, member.id, message).run();
    return json({ success: true, messageId: result.meta.last_row_id }, 201);
  }

  if (action === "report") {
    const chatId = Number(body.chatId);
    const reason = safeText(body.reason || "community_guidelines", 80);
    if (!Number.isInteger(chatId) || chatId < 1) return json({ error: "invalid_chat_id" }, 400);
    try {
      await db.prepare("INSERT INTO one_live_reports(chat_id,reporter_id,reason) VALUES(?,?,?)").bind(chatId, member.id, reason).run();
      await db.prepare("UPDATE one_live_chat SET status='reported' WHERE id=?").bind(chatId).run();
      return json({ success: true }, 201);
    } catch { return json({ error: "report_already_submitted_or_invalid" }, 409); }
  }
  return json({ error: "unknown_action" }, 400);
}
