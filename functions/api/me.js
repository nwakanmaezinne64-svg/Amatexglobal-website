import { json, requireDatabase, findSessionMember } from "../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  try {
    const db = requireDatabase(env);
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
  } catch {
    return json({ error: "Member service is not configured yet." }, 503);
  }
}
