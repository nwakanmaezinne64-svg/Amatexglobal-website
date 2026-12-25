import { json, requireDatabase, clearSession } from "../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  try {
    const db = requireDatabase(env);
    const cookie = await clearSession(request, db);
    return json({ message: "You have been signed out." }, 200, { "Set-Cookie": cookie });
  } catch {
    return json({ error: "Sign-out is temporarily unavailable." }, 503);
  }
}
