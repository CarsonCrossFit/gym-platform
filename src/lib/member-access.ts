import "server-only";
import { supabaseAdmin } from "./supabase/server";

type Admin = ReturnType<typeof supabaseAdmin>;
const MEMBER_STATUSES = ["active", "past_due", "frozen", "trial"];

/** Members with an email who can't sign in to the app yet. */
export async function membersWithoutLogin(gymId: string, admin: Admin = supabaseAdmin()) {
  const { data } = await admin.from("people").select("id, first_name, last_name, email")
    .eq("gym_id", gymId).eq("is_sample", false).is("archived_at", null).is("user_id", null)
    .in("status", MEMBER_STATUSES).not("email", "is", null);
  return (data ?? []).filter((p) => (p.email ?? "").includes("@"));
}

/**
 * Gives every current member a login (no email is sent), so they can open the app and use
 * "Email me a link" with the email the gym has for them. Up to `limit` per run.
 */
export async function grantMemberLogins(gymId: string, limit = 100) {
  const admin = supabaseAdmin();
  const todo = (await membersWithoutLogin(gymId, admin)).slice(0, limit);
  let created = 0;
  const shared: string[] = [], failed: string[] = [];
  for (const p of todo) {
    const email = p.email!.trim().toLowerCase();
    let userId: string | null = null;
    const made = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { first_name: p.first_name, last_name: p.last_name } });
    if (made.data.user) userId = made.data.user.id;
    else {
      // Already has a login (another gym, or staff): find it without sending anything.
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      userId = link.data.user?.id ?? null;
    }
    if (!userId) { failed.push(`${p.first_name} ${p.last_name}`.trim()); continue; }
    const { data: taken } = await admin.from("gym_users").select("person_id").eq("gym_id", gymId).eq("user_id", userId).maybeSingle();
    if (taken && taken.person_id !== p.id) { shared.push(`${p.first_name} ${p.last_name}`.trim()); continue; }
    if (!taken) {
      const { error } = await admin.from("gym_users").insert({ gym_id: gymId, user_id: userId, role: "member", person_id: p.id, email });
      if (error) { failed.push(`${p.first_name} ${p.last_name}`.trim()); continue; }
    }
    await admin.from("people").update({ user_id: userId }).eq("id", p.id);
    created++;
  }
  const left = (await membersWithoutLogin(gymId, admin)).length;
  return { created, shared, failed, left };
}
