"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";

type R = { error?: string; ok?: string };

/** Owner: ask owners, managers and front desk to use two-step sign-in. */
export async function setRequireTwoStep(on: boolean): Promise<R> {
  const ctx = await requireContext(["owner"]);
  const supabase = await supabaseServer();
  if (on) {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (data?.currentLevel !== "aal2") return { error: "Turn two-step sign-in on for yourself first, so you can't be locked out." };
  }
  const rules = { ...ctx.settings.rules, require_two_step: on };
  const { error } = await supabase.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  await supabaseAdmin().from("audit_log").insert({ gym_id: ctx.gymId, actor: ctx.userId, table_name: "gym_settings", record_id: ctx.gymId, action: on ? "two_step_required" : "two_step_optional" });
  revalidatePath("/account/security");
  return { ok: on ? "Done. Owners, managers and front desk will be asked to set it up the next time they open the app." : "Two-step sign-in is now optional at your gym." };
}

/**
 * Lost phone: an owner or manager clears a staff member's two-step sign-in so they can sign in with their password and set it up again.
 * Owners can reset anyone at their gym but themselves; managers can reset coaches and front desk.
 */
export async function resetTwoStep(userId: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (userId === ctx.userId) return { error: "You can't reset your own. Ask another owner, or the software's support team." };
  const admin = supabaseAdmin();
  const { data: gu } = await admin.from("gym_users").select("role").eq("gym_id", ctx.gymId).eq("user_id", userId).maybeSingle();
  if (!gu) return { error: "That person doesn't have a login at your gym." };
  if (ctx.role === "manager" && ["owner", "manager"].includes(gu.role)) return { error: "Only an owner can reset an owner's or manager's two-step sign-in." };
  const n = await clearFactors(userId);
  await admin.from("audit_log").insert({ gym_id: ctx.gymId, actor: ctx.userId, table_name: "auth.mfa_factors", record_id: userId, action: "two_step_reset", after: { removed: n } });
  revalidatePath("/admin/staff", "layout");
  return { ok: n ? "Reset. They can sign in with just their password now, then set it up again." : "They didn't have two-step sign-in on." };
}

export async function clearFactors(userId: string) {
  const admin = supabaseAdmin();
  const { data } = await admin.auth.admin.mfa.listFactors({ userId });
  const list = data?.factors ?? [];
  for (const f of list) await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
  return list.filter((f) => f.status === "verified").length;
}
