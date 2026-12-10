"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { FEATURES } from "@/lib/plan";

type R = { ok?: string; error?: string; url?: string } | null;
const COOKIE = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production" };
const STATUSES = ["trial", "active", "past_due", "read_only", "cancelled", "comped"] as const;

/** Every owner-console action starts here: signed in and on the platform team, checked by the database. */
async function requirePlatform() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: ok } = await supabase.rpc("is_platform_admin");
  if (ok !== true) throw new Error("Only the platform team can do that.");
  return { user, admin: supabaseAdmin() };
}

async function audit(admin: ReturnType<typeof supabaseAdmin>, user: { id: string; email?: string | null }, gym: string | null, action: string, detail: Record<string, unknown> = {}) {
  await admin.from("platform_audit").insert({ actor: user.id, actor_email: user.email ?? null, gym_id: gym, action, detail });
}

const done = (gym?: string) => { revalidatePath("/platform", "layout"); if (gym) revalidatePath("/admin", "layout"); };

// ---------- one gym ----------
export async function setGymPlan(gym: string, plan: string, interval: "month" | "year"): Promise<R> {
  const { user, admin } = await requirePlatform();
  const { data: p } = await admin.from("platform_plans").select("key").eq("key", plan).maybeSingle();
  if (!p) return { error: "Unknown plan." };
  const { data: before } = await admin.from("gym_accounts").select("plan_key, billing_interval").eq("gym_id", gym).single();
  const { error } = await admin.from("gym_accounts").update({ plan_key: plan, billing_interval: interval === "year" ? "year" : "month" }).eq("gym_id", gym);
  if (error) return { error: error.message };
  await audit(admin, user, gym, "plan_changed", { from: before?.plan_key, to: plan, interval });
  done(gym);
  return { ok: "Plan saved." };
}

export async function setGymStatus(gym: string, status: string): Promise<R> {
  const { user, admin } = await requirePlatform();
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return { error: "Unknown status." };
  const { data: before } = await admin.from("gym_accounts").select("status, trial_ends_at").eq("gym_id", gym).single();
  const patch: Record<string, unknown> = { status };
  if (status === "past_due") patch.past_due_since = new Date().toISOString();
  if (status === "active" || status === "comped") patch.past_due_since = null;
  if (status === "cancelled") patch.cancelled_at = new Date().toISOString();
  if (status === "trial" && (!before?.trial_ends_at || new Date(before.trial_ends_at) < new Date())) patch.trial_ends_at = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const { error } = await admin.from("gym_accounts").update(patch).eq("gym_id", gym);
  if (error) return { error: error.message };
  await audit(admin, user, gym, "status_changed", { from: before?.status, to: status });
  done(gym);
  return { ok: "Status saved." };
}

export async function extendTrial(gym: string, days: number): Promise<R> {
  const { user, admin } = await requirePlatform();
  const d = Math.max(1, Math.min(60, Math.round(days)));
  const { data: a } = await admin.from("gym_accounts").select("status, trial_ends_at").eq("gym_id", gym).single();
  if (!a) return { error: "Gym not found." };
  const from = a.trial_ends_at && new Date(a.trial_ends_at) > new Date() ? new Date(a.trial_ends_at) : new Date();
  const until = new Date(from.getTime() + d * 86_400_000).toISOString();
  const { error } = await admin.from("gym_accounts").update({ status: "trial", trial_ends_at: until }).eq("gym_id", gym);
  if (error) return { error: error.message };
  await audit(admin, user, gym, "trial_extended", { days: d, until });
  done(gym);
  return { ok: `Trial extended by ${d} days.` };
}

/** Per-gym switches that override the plan: on, off, or follow the plan. */
export async function setGymFlag(gym: string, feature: string, value: "on" | "off" | "plan"): Promise<R> {
  const { user, admin } = await requirePlatform();
  if (!FEATURES.some((f) => f.key === feature)) return { error: "Unknown feature." };
  const { data: a } = await admin.from("gym_accounts").select("flags").eq("gym_id", gym).single();
  const flags = { ...((a?.flags as Record<string, boolean>) ?? {}) };
  if (value === "plan") delete flags[feature]; else flags[feature] = value === "on";
  const { error } = await admin.from("gym_accounts").update({ flags }).eq("gym_id", gym);
  if (error) return { error: error.message };
  await audit(admin, user, gym, "flags_changed", { feature, value });
  done(gym);
  return { ok: "Saved." };
}

export async function saveGymNote(gym: string, note: string): Promise<R> {
  const { user, admin } = await requirePlatform();
  const { error } = await admin.from("gym_accounts").update({ note: note.trim().slice(0, 2000) || null }).eq("gym_id", gym);
  if (error) return { error: error.message };
  await audit(admin, user, gym, "note_saved");
  done();
  return { ok: "Note saved." };
}

/** Open a gym's screens look-only. Only works while that gym's owner has allowed it (the database checks too). */
export async function openSupport(gym: string): Promise<R> {
  const { user, admin } = await requirePlatform();
  const [{ data: grant }, { data: member }] = await Promise.all([
    admin.from("support_grants").select("id").eq("gym_id", gym).is("revoked_at", null).gt("expires_at", new Date().toISOString()).limit(1).maybeSingle(),
    admin.from("gym_users").select("role").eq("gym_id", gym).eq("user_id", user.id).maybeSingle(),
  ]);
  const jar = await cookies();
  if (member) {
    // your own gym: just switch to it
    jar.set("gym_id", gym, { ...COOKIE, maxAge: 60 * 60 * 24 * 365 });
    jar.delete("support_gym");
    redirect("/admin");
  }
  if (!grant) return { error: "The gym's owner hasn't allowed support access. They can turn it on in Settings > Plan & billing." };
  jar.set("support_gym", gym, { ...COOKIE, maxAge: 60 * 60 * 4 });
  await audit(admin, user, gym, "support_start");
  redirect("/admin");
}

// ---------- plans ----------
export async function savePlan(_: R, fd: FormData): Promise<R> {
  const { user, admin } = await requirePlatform();
  const key = String(fd.get("key") || "").trim().toLowerCase();
  if (!/^[a-z0-9_]{2,30}$/.test(key)) return { error: "The plan's short code needs 2 to 30 lowercase letters, numbers or _." };
  const dollars = (n: string) => { const v = Number(String(fd.get(n) || "0").replace(/[$,\s]/g, "")); return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : NaN; };
  const limit = (n: string) => { const v = String(fd.get(n) || "").trim(); if (!v) return null; const x = Math.round(Number(v)); return Number.isFinite(x) && x > 0 ? x : NaN; };
  const row = {
    key,
    name: String(fd.get("name") || "").trim().slice(0, 40),
    tagline: String(fd.get("tagline") || "").trim().slice(0, 120),
    price_month_cents: dollars("price_month"),
    price_year_cents: dollars("price_year"),
    member_limit: limit("member_limit"),
    staff_limit: limit("staff_limit"),
    location_limit: Math.max(1, Math.round(Number(fd.get("location_limit") || 1)) || 1),
    sms_included: Math.max(0, Math.round(Number(fd.get("sms_included") || 0)) || 0),
    features: FEATURES.map((f) => f.key).filter((k) => fd.get(`f_${k}`) === "on"),
    is_public: fd.get("is_public") === "on",
    sort: Math.round(Number(fd.get("sort") || 0)) || 0,
  };
  if (!row.name) return { error: "Give the plan a name." };
  if ([row.price_month_cents, row.price_year_cents].some(Number.isNaN)) return { error: "Prices must be dollar amounts." };
  if ([row.member_limit, row.staff_limit].some((v) => Number.isNaN(v))) return { error: "Limits must be whole numbers above 0, or empty for no limit." };
  const { error } = await admin.from("platform_plans").upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return { error: error.message };
  await audit(admin, user, null, "plan_saved", { key, price_month_cents: row.price_month_cents, features: row.features.length });
  done();
  return { ok: `${row.name} saved.` };
}

// ---------- platform settings ----------
export async function savePlatformSettings(_: R, fd: FormData): Promise<R> {
  const { user, admin } = await requirePlatform();
  const trial = Math.round(Number(fd.get("trial_days") || 14));
  if (!(trial >= 0 && trial <= 90)) return { error: "Trial length must be 0 to 90 days." };
  const plan = String(fd.get("default_plan") || "growth");
  const { data: p } = await admin.from("platform_plans").select("key").eq("key", plan).maybeSingle();
  if (!p) return { error: "Pick a plan for new gyms." };
  const until = String(fd.get("banner_until") || "").trim();
  const email = String(fd.get("support_email") || "").trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "The support email doesn't look right." };
  const grace = Math.round(Number(fd.get("grace_days") ?? 14));
  if (!(grace >= 0 && grace <= 60)) return { error: "Days to fix a failed payment must be 0 to 60." };
  const feePct = Number(String(fd.get("platform_fee") ?? "0").replace("%", "").trim() || 0);
  if (!(feePct >= 0 && feePct <= 10)) return { error: "Your cut must be between 0% and 10%." };
  const legalUpdated = String(fd.get("legal_updated") || "").trim();
  if (legalUpdated && !/^\d{4}-\d{2}-\d{2}$/.test(legalUpdated)) return { error: "Pick the date the terms were last updated." };
  const legalReviewed = fd.get("legal_reviewed") === "on";
  const signupsOpen = fd.get("signups_open") === "on";
  const row = {
    signups_open: signupsOpen,
    trial_days: trial,
    default_plan: plan,
    banner: String(fd.get("banner") || "").trim().slice(0, 280) || null,
    banner_until: until ? new Date(`${until}T23:59:59`).toISOString() : null,
    support_email: email || null,
    platform_fee_bps: Math.round(feePct * 100),
    grace_days: grace,
    product_name: String(fd.get("product_name") || "").trim().slice(0, 40) || null,
    legal_name: String(fd.get("legal_name") || "").trim().slice(0, 120) || null,
    legal_state: String(fd.get("legal_state") || "").trim().slice(0, 40) || "California",
    legal_reviewed: legalReviewed,
    ...(legalUpdated ? { legal_updated: legalUpdated } : {}),
    updated_at: new Date().toISOString(),
  };
  const { error } = await admin.from("platform_settings").update(row).eq("id", true);
  if (error) return { error: error.message };
  await audit(admin, user, null, "settings_saved", { signups_open: row.signups_open, trial_days: trial, default_plan: plan, banner: !!row.banner, fee_pct: feePct });
  revalidatePath("/", "layout");
  return { ok: signupsOpen && !legalReviewed ? "Saved. Sign-ups are open while the terms still say draft: have them reviewed soon." : "Saved." };
}

/** Delete a cancelled gym and everything in it. The person types the gym's name; the database does the safety checks. */
export async function deleteGymForGood(gym: string, typed: string): Promise<R> {
  const { user, admin } = await requirePlatform();
  const { data: g } = await admin.from("gyms").select("name").eq("id", gym).maybeSingle();
  if (!g) return { error: "That gym is already gone." };
  if (typed.trim().toLowerCase() !== g.name.trim().toLowerCase()) return { error: `Type the gym's name exactly ("${g.name}") to confirm.` };
  const { deleteGym } = await import("@/lib/gym-data");
  const r = await deleteGym(gym, user);
  if ("error" in r) return { error: r.error };
  revalidatePath("/platform", "layout");
  redirect(`/platform/gyms?deleted=${encodeURIComponent(g.name)}&people=${r.people}`);
}

/** A customer gym's owner lost their phone: clear their two-step sign-in (after you've checked it's really them). Logged. */
export async function resetOwnerTwoStep(gym: string, userId: string): Promise<R> {
  const { user, admin } = await requirePlatform();
  const { data: gu } = await admin.from("gym_users").select("role, email").eq("gym_id", gym).eq("user_id", userId).maybeSingle();
  if (!gu || !["owner", "manager"].includes(gu.role)) return { error: "That login isn't an owner or manager of this gym." };
  const { data } = await admin.auth.admin.mfa.listFactors({ userId });
  const list = data?.factors ?? [];
  for (const f of list) await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
  await audit(admin, user, gym, "two_step_reset", { email: gu.email, removed: list.filter((f) => f.status === "verified").length });
  done(gym);
  return { ok: `Reset. ${gu.email ?? "They"} can sign in with just their password now, then set it up again.` };
}

/** Without the Vercel connection: after adding a gym's domain in Vercel by hand, mark it connected here (or back to waiting). */
export async function setDomainStatus(gym: string, id: string, status: "active" | "pending"): Promise<R> {
  const { user, admin } = await requirePlatform();
  const { data: row } = await admin.from("gym_domains").select("domain").eq("id", id).eq("gym_id", gym).maybeSingle();
  if (!row) return { error: "Not found." };
  await admin.from("gym_domains").update({ status, last_error: status === "active" ? null : "Waiting for the software team to connect it on their side.", verified_at: status === "active" ? new Date().toISOString() : null, hosting_added: status === "active" }).eq("id", id);
  await audit(admin, user, gym, status === "active" ? "domain_connected" : "domain_unmarked", { domain: row.domain });
  done(gym);
  return { ok: status === "active" ? `${row.domain} marked connected.` : `${row.domain} set back to waiting.` };
}
