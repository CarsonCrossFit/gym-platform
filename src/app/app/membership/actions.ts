"use server";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { friendlyStripeError, BillingError } from "@/lib/stripe";
import * as B from "@/lib/billing";

type R = { error?: string; ok?: string };

/** Members may only act on memberships Row Level Security lets them see (their own / their kids'). */
async function mine(membershipId: string) {
  await requireContext();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("memberships").select("id, person_id, payer_person_id, plan_id").eq("id", membershipId).maybeSingle();
  if (!data) throw new BillingError("Membership not found.");
  return data;
}

async function wrap<T>(fn: () => Promise<T>): Promise<R & { data?: T }> {
  try { return { ok: "Done.", data: await fn() }; } catch (e) { return { error: friendlyStripeError(e) }; }
}

export async function memberFreeze(membershipId: string, startDate: string, weeks: number): Promise<R> {
  const ctx = await requireContext();
  const r = await wrap(async () => { await mine(membershipId); return B.freezeMembership({ membershipId, startDate, weeks, reason: "Requested in app", actor: ctx.userId }); });
  revalidatePath("/app", "layout");
  const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return r.error ? r : { ok: `Frozen. You're back on ${nice(r.data!.end)}, and billing pauses until then.` };
}

export async function memberEndFreeze(membershipId: string): Promise<R> {
  const ctx = await requireContext();
  const r = await wrap(async () => { await mine(membershipId); return B.endFreeze(membershipId, ctx.userId); });
  revalidatePath("/app", "layout");
  return r.error ? r : { ok: "Welcome back! Your membership is active again." };
}

export async function memberCancel(membershipId: string, reason: string, comment: string): Promise<R> {
  const ctx = await requireContext();
  if (!reason) return { error: "Pick a reason." };
  const r = await wrap(async () => { await mine(membershipId); return B.cancelMembership(membershipId, { when: "period_end", reason, comment, actor: ctx.userId }); });
  revalidatePath("/app", "layout");
  const nice = new Date(`${r.data?.effective}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return r.error ? r : { ok: `Cancelled. You can keep coming until ${nice}, and you won't be charged again.` };
}

export async function memberUndoCancel(membershipId: string): Promise<R> {
  const ctx = await requireContext();
  const r = await wrap(async () => { await mine(membershipId); return B.undoCancel(membershipId, ctx.userId); });
  revalidatePath("/app", "layout");
  return r.error ? r : { ok: "You're staying. Glad to have you!" };
}

export async function memberPreviewChange(membershipId: string, planId: string) {
  await requireContext();
  return wrap(async () => {
    await mine(membershipId);
    const supabase = await supabaseServer();
    const { data: plan } = await supabase.from("plans").select("id").eq("id", planId).eq("visible_online", true).eq("is_active", true).maybeSingle();
    if (!plan) throw new BillingError("That plan isn't available online. Ask the front desk.");
    return B.previewPlanChange(membershipId, planId);
  });
}

export async function memberChangePlan(membershipId: string, planId: string, prorationDate: number): Promise<R> {
  const ctx = await requireContext();
  const r = await wrap(async () => {
    await mine(membershipId);
    const supabase = await supabaseServer();
    const { data: plan } = await supabase.from("plans").select("id").eq("id", planId).eq("visible_online", true).eq("is_active", true).maybeSingle();
    if (!plan) throw new BillingError("That plan isn't available online.");
    return B.changePlan(membershipId, planId, prorationDate, ctx.userId);
  });
  revalidatePath("/app", "layout");
  return r.error ? r : { ok: "Plan changed." };
}

export async function memberUpdateCard(): Promise<R & { url?: string }> {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Your login isn't linked to a member profile. Ask the front desk." };
  const r = await wrap(() => B.createUpdateCardSession({ personId: ctx.personId!, returnPath: "/app/membership" }));
  return r.error ? r : { ok: "Ready.", url: r.data };
}
