import { json, requireDatabase, isSameOrigin, hashPassword, randomToken, createSession, validEmail } from "../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) return json({ error: "Request origin not allowed." }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Please send valid JSON." }, 400); }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (fullName.length < 2 || fullName.length > 100) {
    return json({ error: "Enter your name (2 to 100 characters)." }, 400);
  }
  if (!validEmail(email)) return json({ error: "Enter a valid email address." }, 400);
  if (password.length < 12 || password.length > 128) {
    return json({ error: "Your password must be 12 to 128 characters long." }, 400);
  }

  try {
    const db = requireDatabase(env);
    const existing = await db.prepare("SELECT id FROM members WHERE email = ? COLLATE NOCASE").bind(email).first();
    if (existing) return json({ error: "An account with that email already exists." }, 409);

    const id = crypto.randomUUID();
    const salt = randomToken(16);
    const passwordHash = await hashPassword(password, salt);

    await db.prepare(
      "INSERT INTO members (id, full_name, email, password_hash, password_salt, role) VALUES (?, ?, ?, ?, ?, 'member')"
    ).bind(id, fullName, email, passwordHash, salt).run();

    const session = await createSession(db, id);
    return json({
      message: "Your AmatexGlobal member account has been created.",
      member: { id, fullName, email, role: "member" }
    }, 201, { "Set-Cookie": session.cookie });
  } catch (error) {
    console.error("AmatexGlobal registration error:", error);
    if (String(error?.message || "").includes("UNIQUE")) {
      return json({ error: "An account with that email already exists." }, 409);
    }
    return json({ error: "Member registration is temporarily unavailable. Check the D1 setup." }, 503);
  }
}
