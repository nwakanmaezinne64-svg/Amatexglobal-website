import { json, requireDatabase, isSameOrigin, hashPassword, createSession, validEmail } from "../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return json({ error: "Request origin not allowed." }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Please send valid JSON." }, 400); }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!validEmail(email) || password.length < 1 || password.length > 128) {
    return json({ error: "Email or password is incorrect." }, 401);
  }

  try {
    const db = requireDatabase(env);
    const member = await db.prepare(
      "SELECT id, full_name, email, password_hash, password_salt, role, status FROM members WHERE email = ? COLLATE NOCASE LIMIT 1"
    ).bind(email).first();

    if (!member || member.status !== "active") {
      return json({ error: "Email or password is incorrect." }, 401);
    }

    const candidate = await hashPassword(password, member.password_salt);
    if (candidate !== member.password_hash) {
      return json({ error: "Email or password is incorrect." }, 401);
    }

    const session = await createSession(db, member.id);
    return json({
      message: "Signed in successfully.",
      member: { id: member.id, fullName: member.full_name, email: member.email, role: member.role }
    }, 200, { "Set-Cookie": session.cookie });
  } catch {
    return json({ error: "Sign-in is temporarily unavailable. Check the D1 setup." }, 503);
  }
}
