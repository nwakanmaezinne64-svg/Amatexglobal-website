import { json, isSameOrigin, findSessionMember, requireDatabase } from "../_lib/auth.js";

// Admin-only, server-side CJ credential check.
// Never return or log CJ access/refresh tokens or the API key.
export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return json({ error: "Request origin not allowed." }, 403);

  let db;
  try {
    db = requireDatabase(env);
  } catch {
    return json({ error: "Member database is unavailable." }, 503);
  }

  let member;
  try {
    member = await findSessionMember(request, db);
  } catch {
    return json({ error: "Could not verify the signed-in member." }, 503);
  }

  if (!member) return json({ error: "Please sign in." }, 401);
  if (member.role !== "admin") return json({ error: "Administrator access required." }, 403);

  if (!env.CJ_API_KEY) {
    return json({ error: "CJ_API_KEY Production Secret is not configured." }, 503);
  }

  try {
    const response = await fetch(
      "https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: env.CJ_API_KEY })
      }
    );

    let payload;
    try {
      payload = await response.json();
    } catch {
      return json({ error: "CJ returned an unreadable response." }, 502);
    }

    const success = response.ok &&
      (payload?.code === 200 || payload?.code === 0 || payload?.code === undefined) &&
      payload?.result !== false &&
      typeof payload?.data?.accessToken === "string" &&
      payload.data.accessToken.length > 0;

    if (!success) {
      return json({
        connected: false,
        error: "CJ did not accept the credentials. Check the CJ API key and account authorization in CJ."
      }, 502);
    }

    return json({
      connected: true,
      message: "CJ authentication succeeded. Tokens were not returned to the browser.",
      accessTokenExpiresAt: payload.data.accessTokenExpiryDate || null,
      refreshTokenExpiresAt: payload.data.refreshTokenExpiryDate || null
    });
  } catch {
    return json({ error: "Could not reach CJ. Try again later." }, 502);
  }
}
