"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { requireContext, homeFor } from "@/lib/context";
import type { Role } from "@/lib/types";

const COOKIE = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production" };

/** Someone who works at more than one gym picks which one they're in. */
export async function switchGym(gymId: string) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: row } = await supabase.from("gym_users").select("role").eq("user_id", user.id).eq("gym_id", gymId).maybeSingle();
  if (!row) return { error: "You're not part of that gym." };
  const jar = await cookies();
  jar.set("gym_id", gymId, { ...COOKIE, maxAge: 60 * 60 * 24 * 365 });
  jar.delete("support_gym");
  redirect(homeFor(row.role as Role));
}

/** Leave a support visit (works while in it: it doesn't go through the read-only guard). */
export async function exitSupport() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const jar = await cookies();
  const gym = jar.get("support_gym")?.value;
  jar.delete("support_gym");
  if (user && gym) await supabaseAdmin().from("platform_audit").insert({ actor: user.id, actor_email: user.email, gym_id: gym, action: "support_end" });
  redirect(gym ? `/platform/gyms/${gym}` : "/platform");
}

/** The gym owner lets the platform's support team look at their gym (read-only) for a while. */
export async function grantSupport(days: number, reason: string) {
  const ctx = await requireContext(["owner"]);
  if (ctx.support) return { error: "Support mode is read-only." };
  const d = [1, 3, 7].includes(days) ? days : 1;
  const admin = supabaseAdmin();
  const expires = new Date(Date.now() + d * 86_400_000).toISOString();
  const { error } = await admin.from("support_grants").insert({ gym_id: ctx.gymId, granted_by: ctx.userId, reason: reason.trim().slice(0, 280) || null, expires_at: expires });
  if (error) return { error: error.message };
  await admin.from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "support_granted", detail: { days: d } });
  revalidatePath("/admin/settings/plan");
  return { ok: `Support can look at your gym (read-only) for ${d === 1 ? "24 hours" : `${d} days`}.` };
}

export async function revokeSupport() {
  const ctx = await requireContext(["owner"]);
  if (ctx.support) return { error: "Support mode is read-only." };
  const admin = supabaseAdmin();
  await admin.from("support_grants").update({ revoked_at: new Date().toISOString() }).eq("gym_id", ctx.gymId).is("revoked_at", null);
  await admin.from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "support_revoked" });
  revalidatePath("/admin/settings/plan");
  return { ok: "Support access turned off." };
}

/** During the free trial the owner can try a different plan; after it, plan changes go through card billing. */
export async function choosePlan(key: string) {
  const ctx = await requireContext(["owner"]);
  if (ctx.support) return { error: "Support mode is read-only." };
  const admin = supabaseAdmin();
  const [{ data: acc }, { data: plan }] = await Promise.all([
    admin.from("gym_accounts").select("plan_key, status").eq("gym_id", ctx.gymId).single(),
    admin.from("platform_plans").select("key, name, is_public").eq("key", key).maybeSingle(),
  ]);
  if (!acc || !plan || !plan.is_public) return { error: "That plan isn't available." };
  if (acc.status === "comped") return { error: "Your own gym already has every feature, free." };
  if (acc.plan_key === key) return { ok: `You're already on ${plan.name}.` };
  if (acc.status !== "trial") return { error: "Plan changes for paying gyms are made with card billing, which isn't switched on yet." };
  const { error } = await admin.from("gym_accounts").update({ plan_key: key }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  await admin.from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "plan_changed", detail: { from: acc.plan_key, to: key, during: "trial" } });
  revalidatePath("/admin", "layout");
  return { ok: `Your trial is now on the ${plan.name} plan.` };
}
