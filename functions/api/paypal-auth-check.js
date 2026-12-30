import { json, findSessionMember } from "../_lib/auth.js";

// This endpoint authenticates an existing PayPal app only.
// It never creates or captures an order and never returns tokens or credentials.
export async function onRequestPost({ request, env }) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    return json({ connected: false, error: "Request origin not allowed." }, 403);
  }
  if (!env.DB) {
    return json({ connected: false, error: "Member database binding DB is unavailable." }, 503);
  }
  let member;
  try {
    member = await findSessionMember(request, env.DB);
  } catch {
    return json({ connected: false, error: "Could not verify the signed-in member." }, 503);
  }
  if (!member) return json({ connected: false, error: "Please sign in to AmatexGlobal." }, 401);
  if (member.role !== "admin") return json({ connected: false, error: "Administrator access required." }, 403);

  const mode = String(env.PAYPAL_ENV || "live").toLowerCase();
  if (!["live", "sandbox"].includes(mode)) {
    return json({ connected: false, error: "PAYPAL_ENV must be live or sandbox." }, 503);
  }
  const missing = ["PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"].filter(key =>
    typeof env[key] !== "string" || !env[key].trim()
  );
  if (missing.length) {
    return json({ connected: false, mode, error: "Missing server configuration: " + missing.join(", ") }, 503);
  }
  const base = mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

  try {
    const credentials = btoa(env.PAYPAL_CLIENT_ID + ":" + env.PAYPAL_CLIENT_SECRET);
    const response = await fetch(base + "/v1/oauth2/token", {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Basic " + credentials,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json"
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) {
      return json({ connected: false, mode, error: response.status === 401
        ? "PayPal rejected the credentials. Verify the app ID, secret and selected environment."
        : "PayPal authentication was unsuccessful. Check the app and merchant account." }, 502);
    }
    const result = await response.json();
    if (typeof result.access_token !== "string" || !result.access_token ||
        String(result.token_type).toLowerCase() !== "bearer") {
      return json({ connected: false, mode, error: "PayPal did not return a valid access token." }, 502);
    }
    return json({
      connected: true,
      mode,
      checkoutEnabled: false,
      message: "PayPal API authentication succeeded. This does not verify merchant eligibility or enable checkout."
    });
  } catch {
    return json({ connected: false, mode, error: "Could not complete PayPal authentication. Please try again later." }, 502);
  }
}
