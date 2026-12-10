"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { requireContext, homeFor } from "@/lib/context";
import type { Role } from "@/lib/types";
import { friendlyStripeError } from "@/lib/stripe";
import { startSoftwareCheckout, changeSoftwarePlan, setSoftwareCancel, softwarePortal, type Interval } from "@/lib/software-billing";
import { fmtDate } from "@/lib/utils";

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
  const ctx = await requireContext(["owner"], { whilePaused: true });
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
  const ctx = await requireContext(["owner"], { whilePaused: true });
  if (ctx.support) return { error: "Support mode is read-only." };
  const admin = supabaseAdmin();
  await admin.from("support_grants").update({ revoked_at: new Date().toISOString() }).eq("gym_id", ctx.gymId).is("revoked_at", null);
  await admin.from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "support_revoked" });
  revalidatePath("/admin/settings/plan");
  return { ok: "Support access turned off." };
}

/** Pick a plan. During a trial without a card it just switches what the trial shows; with a card it changes
 *  the Stripe subscription (the difference is prorated on the next bill). */
export async function choosePlan(key: string, interval?: Interval) {
  const ctx = await requireContext(["owner"], { whilePaused: true });
  if (ctx.support) return { error: "Support mode is read-only." };
  const admin = supabaseAdmin();
  const [{ data: acc }, { data: plan }] = await Promise.all([
    admin.from("gym_accounts").select("plan_key, status, stripe_subscription_id, billing_interval").eq("gym_id", ctx.gymId).single(),
    admin.from("platform_plans").select("key, name, is_public").eq("key", key).maybeSingle(),
  ]);
  if (!acc || !plan || !plan.is_public) return { error: "That plan isn't available." };
  if (acc.status === "comped") return { error: "Your own gym already has every feature, free." };
  const every = (interval ?? acc.billing_interval) as Interval;
  if (acc.stripe_subscription_id && acc.status !== "cancelled") {
    if (acc.plan_key === key && acc.billing_interval === every) return { ok: `You're already on ${plan.name}.` };
    try {
      const name = await changeSoftwarePlan(ctx.gymId, key, every);
      await admin.from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "plan_changed", detail: { from: acc.plan_key, to: key, interval: every } });
      revalidatePath("/admin", "layout");
      return { ok: `You're now on ${name}, billed ${every === "year" ? "yearly" : "monthly"}. Any difference is on your next bill.` };
    } catch (e) { return { error: friendlyStripeError(e) }; }
  }
  if (acc.plan_key === key) return { ok: `You're already on ${plan.name}.` };
  if (acc.status !== "trial") return { error: "Add a card to choose a plan." };
  const { error } = await admin.from("gym_accounts").update({ plan_key: key }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  await admin.from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "plan_changed", detail: { from: acc.plan_key, to: key, during: "trial" } });
  revalidatePath("/admin", "layout");
  return { ok: `Your trial is now on the ${plan.name} plan.` };
}

/** Stripe's checkout page to add a card and start the plan (after the trial, if one is running). */
export async function startSubscription(key: string, interval: Interval) {
  const ctx = await requireContext(["owner"], { whilePaused: true });
  if (ctx.support) return { error: "Support mode is read-only." };
  try {
    return { url: await startSoftwareCheckout(ctx.gymId, key, interval === "year" ? "year" : "month", { email: ctx.email, gymName: ctx.gymName }) };
  } catch (e) { return { error: friendlyStripeError(e) }; }
}

/** Stripe's billing page: change the card, see invoices. */
export async function manageBilling() {
  const ctx = await requireContext(["owner"], { whilePaused: true });
  if (ctx.support) return { error: "Support mode is read-only." };
  try { return { url: await softwarePortal(ctx.gymId) }; } catch (e) { return { error: friendlyStripeError(e) }; }
}

/** Cancel at the end of the paid period, or keep going after all. */
export async function cancelSoftware(cancel: boolean) {
  const ctx = await requireContext(["owner"], { whilePaused: true });
  if (ctx.support) return { error: "Support mode is read-only." };
  try {
    const end = await setSoftwareCancel(ctx.gymId, cancel);
    await supabaseAdmin().from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: cancel ? "cancel_requested" : "cancel_undone" });
    revalidatePath("/admin", "layout");
    const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
    return { ok: cancel ? `Cancelled. Everything keeps working until ${end ? fmtDate(end.toISOString(), tz) : "the end of this period"}; nothing more is charged.` : "Your subscription carries on as normal." };
  } catch (e) { return { error: friendlyStripeError(e) }; }
}
