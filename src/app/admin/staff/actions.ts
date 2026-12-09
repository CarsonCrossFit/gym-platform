"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN, DESK } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email";
import type { Role } from "@/lib/types";

export type InviteResult = { error?: string; link?: string; emailed?: boolean; name?: string } | null;

function siteUrl() {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.NEXT_PUBLIC_SITE_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/$/, "");
}

/** Creates (or reuses) a login for a person and gives them a role in this gym. */
async function invite(gymId: string, gymName: string, inviterRole: Role, email: string, role: Role, personId: string | null, first?: string, last?: string): Promise<InviteResult> {
  if (role === "owner" && inviterRole !== "owner") return { error: "Only the owner can add another owner." };
  if (inviterRole === "front_desk" && role !== "member") return { error: "Front desk can only invite members." };
  const admin = supabaseAdmin();
  email = email.trim().toLowerCase();

  // make sure a person record exists
  if (!personId) {
    const { data: existing } = await admin.from("people").select("id").eq("gym_id", gymId).ilike("email", email).is("archived_at", null).maybeSingle();
    if (existing) personId = existing.id;
    else {
      const { data: created, error } = await admin.from("people").insert({
        gym_id: gymId, first_name: first || email.split("@")[0], last_name: last || "", email,
        status: role === "member" ? "active" : "active", tags: role === "member" ? [] : ["staff", ...(role === "coach" ? ["coach"] : [])],
      }).select("id").single();
      if (error) return { error: error.message };
      personId = created.id;
    }
  }

  let gen = await admin.auth.admin.generateLink({ type: "invite", email });
  let type = "invite";
  if (gen.error) {
    gen = await admin.auth.admin.generateLink({ type: "magiclink", email });
    type = "magiclink";
  }
  if (gen.error || !gen.data.user) return { error: gen.error?.message ?? "Couldn't create the login." };
  const userId = gen.data.user.id;
  const link = `${siteUrl()}/auth/callback?token_hash=${gen.data.properties.hashed_token}&type=${type}`;

  const { data: existingRole } = await admin.from("gym_users").select("id, role").eq("gym_id", gymId).eq("user_id", userId).maybeSingle();
  if (existingRole?.role === "owner" && role !== "owner") return { error: "That person is the owner; their role can't be changed here." };
  await admin.from("gym_users").upsert({ gym_id: gymId, user_id: userId, role, person_id: personId, email, invited_at: new Date().toISOString() }, { onConflict: "gym_id,user_id" });
  await admin.from("people").update({ user_id: userId }).eq("id", personId);
  await admin.from("audit_log").insert({ gym_id: gymId, table_name: "gym_users", record_id: userId, action: "invite", after: { email, role } });

  const { data: p } = await admin.from("people").select("first_name").eq("id", personId).single();
  const emailed = await sendEmail(email, `You're invited to ${gymName}`,
    `<p>Hi ${p?.first_name ?? ""},</p><p>${gymName} invited you to the gym app${role === "member" ? "" : ` as ${role.replace("_", " ")}`}. Tap the button to set your password and get started.</p><p><a href="${link}" style="background:#111;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;display:inline-block">Accept invite</a></p><p>This link works once and expires in 24 hours.</p>`);
  return { link, emailed, name: p?.first_name };
}

export async function inviteStaff(_: InviteResult, fd: FormData): Promise<InviteResult> {
  const ctx = await requireContext(ADMIN);
  const email = String(fd.get("email") || "");
  const role = String(fd.get("role") || "coach") as Role;
  if (!email.includes("@")) return { error: "Enter a valid email." };
  const r = await invite(ctx.gymId, ctx.gymName, ctx.role, email, role, null, String(fd.get("first_name") || ""), String(fd.get("last_name") || ""));
  revalidatePath("/admin/staff");
  return r;
}

export async function invitePerson(personId: string): Promise<InviteResult> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: p } = await supabase.from("people").select("email, tags").eq("id", personId).eq("gym_id", ctx.gymId).single();
  if (!p?.email) return { error: "Add an email to this person first." };
  const { data: existing } = await supabase.from("gym_users").select("role").eq("person_id", personId).maybeSingle();
  const r = await invite(ctx.gymId, ctx.gymName, ctx.role, p.email, (existing?.role as Role) ?? "member", personId);
  revalidatePath(`/admin/people/${personId}`);
  return r;
}

export async function changeRole(gymUserId: string, role: Role) {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  if (role === "owner" && ctx.role !== "owner") return;
  await supabase.from("gym_users").update({ role }).eq("id", gymUserId).neq("role", "owner");
  revalidatePath("/admin/staff");
}

export async function removeAccess(gymUserId: string) {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: row } = await supabase.from("gym_users").select("role, user_id").eq("id", gymUserId).single();
  if (!row || row.role === "owner" || row.user_id === ctx.userId) return;
  await supabase.from("gym_users").delete().eq("id", gymUserId);
  revalidatePath("/admin/staff");
}
