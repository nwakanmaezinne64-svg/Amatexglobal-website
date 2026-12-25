import { json, requireDatabase, findSessionMember } from "../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  let db;

  try {
    db = requireDatabase(env);
  } catch (error) {
    console.error("AmatexGlobal /api/me: D1 binding unavailable", error);
    return json({ error: "The member database binding is unavailable in this Pages environment." }, 503);
  }

  try {
    const member = await findSessionMember(request, db);
    if (!member) return json({ error: "Please sign in." }, 401);

    return json({
      member: {
        id: member.id,
        fullName: member.full_name,
        email: member.email,
        role: member.role
      }
    });
  } catch (error) {
    console.error("AmatexGlobal /api/me: D1 query failed", error);
    return json({ error: "The member database query failed. Check the Pages Function logs." }, 503);
  }
}
