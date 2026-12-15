"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { fullBrand } from "@/lib/brand-pictures";
import { gymLevels, levelKeyFor, MAX_LEVELS, type Level } from "@/lib/workouts";

type R = { error?: string; ok?: string } | null;

export async function saveBranding(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const name = String(fd.get("name") || "").trim();
  if (!name) return { error: "The gym needs a name." };
  const accent = String(fd.get("accent_color") || "#E4572E");
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return { error: "Pick a color." };
  // the stored brand (screens only get picture links, not the pictures)
  const saved = await fullBrand(ctx.gymId);
  let logo = saved.logo_url ?? null;
  const file = fd.get("logo") as File | null;
  if (fd.get("remove_logo") === "on") logo = null;
  else if (file && file.size > 0) {
    if (file.size > 600_000) return { error: "Logo must be under 600 KB. Try a PNG or SVG export." };
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) return { error: "Logo must be PNG, JPG, SVG or WebP." };
    logo = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
  }
  let icon = saved.icon_url ?? null;
  let iconMade = !!saved.icon_made;
  let iconBg = saved.icon_bg ?? null;
  let iconZoom = saved.icon_zoom;
  const iconFile = fd.get("icon") as File | null;
  const made = String(fd.get("icon_made") || "");
  if (fd.get("remove_icon") === "on") { icon = null; iconMade = false; }
  else if (iconFile && iconFile.size > 0) {
    iconMade = false;
    if (iconFile.size > 600_000) return { error: "App icon must be under 600 KB." };
    if (!/^image\/(png|jpeg)$/.test(iconFile.type)) return { error: "App icon must be a PNG or JPG." };
    icon = `data:${iconFile.type};base64,${Buffer.from(await iconFile.arrayBuffer()).toString("base64")}`;
  } else if (made) {
    // made from the logo in the browser (Settings > Brand > Make my app icon from my logo)
    if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(made) || made.length > 800_000) return { error: "That app icon didn't come through. Try again." };
    icon = made;
    iconMade = true;
    const bg = String(fd.get("icon_bg") || "");
    iconBg = /^#[0-9a-f]{6}$/i.test(bg) ? bg : null;
    const z = Number(fd.get("icon_zoom"));
    iconZoom = Number.isFinite(z) && z > 0 && z < 5 ? z : undefined;
  } else if (iconMade && fd.get("icon_maker_shown")) {
    // they unticked "Make my app icon from my logo": back to the plain logo icon
    icon = null;
    iconMade = false;
  }
  const brand = { ...saved, icon_url: icon, icon_made: iconMade, icon_bg: iconBg, icon_zoom: iconZoom, name, short_name: String(fd.get("short_name") || name), tagline: String(fd.get("tagline") || ""), accent_color: accent, logo_url: logo };
  const contact = { ...ctx.settings.contact };
  for (const k of ["website", "address", "city", "state", "postal_code", "phone", "email", "timezone", "lift_check_url", "google_review_url"] as const) contact[k] = String(fd.get(k) ?? "").trim();
  const { error } = await supabase.from("gym_settings").update({ brand, contact }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  if (ctx.role === "owner") await supabase.from("gyms").update({ name }).eq("id", ctx.gymId);
  revalidatePath("/", "layout");
  return { ok: "Saved. Your brand is updated everywhere." };
}

const NUMBER_RULES = ["booking_window_days", "booking_closes_minutes_before", "cancel_cutoff_hours", "no_show_after_minutes", "waitlist_cutoff_minutes", "past_due_lock_days", "freeze_max_weeks", "freeze_max_per_year", "dunning_lock_day", "dunning_cancel_day", "paying_member_goal"];
const CENTS_RULES = ["late_cancel_fee_cents", "no_show_fee_cents", "freeze_fee_cents"];
const BOOL_RULES = ["late_cancel_fee_enabled", "foundations_required", "show_class_roster", "programming_by_plan"];

export async function saveRules(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const rules: Record<string, unknown> = { ...ctx.settings.rules };
  for (const k of NUMBER_RULES) {
    const v = Number(fd.get(k));
    if (!Number.isFinite(v) || v < 0) return { error: `Check the value for ${k.replaceAll("_", " ")}.` };
    rules[k] = Math.round(v);
  }
  for (const k of CENTS_RULES) rules[k] = Math.round(Number(fd.get(k) || 0) * 100);
  for (const k of BOOL_RULES) rules[k] = fd.get(k) === "on";
  rules.quiet_hours_start = String(fd.get("quiet_hours_start") || "20:00");
  rules.quiet_hours_end = String(fd.get("quiet_hours_end") || "08:00");
  const { error } = await supabase.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout");
  return { ok: "Rules saved" };
}

export async function savePrograms(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const hours = Object.fromEntries(days.map((d) => [d, { open: String(fd.get(`open_${d}`) || "05:00"), close: String(fd.get(`close_${d}`) || "20:00"), closed: fd.get(`closed_${d}`) === "on" }]));
  const { error } = await supabase.from("gym_settings").update({ hours }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings/programs");
  return { ok: "Saved" };
}

export async function publishWaiver(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const title = String(fd.get("title") || "").trim();
  const body = String(fd.get("body") || "").trim();
  if (!title || body.length < 50) return { error: "Add a title and the full waiver text." };
  const { error } = await supabase.rpc("publish_waiver", { p_gym: ctx.gymId, p_title: title, p_body: body });
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout");
  return { ok: "New version published. Everyone will be asked to re-sign before their next booking." };
}

export async function loadSample(): Promise<R> {
  const ctx = await requireContext(["owner"]);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("seed_sample_data", { p_gym: ctx.gymId });
  if (!error) { await supabase.rpc("seed_sample_billing", { p_gym: ctx.gymId }); await supabase.rpc("seed_sample_schedule", { p_gym: ctx.gymId });
    await supabase.rpc("seed_sample_leads", { p_gym: ctx.gymId }); await supabase.rpc("seed_sample_comms", { p_gym: ctx.gymId }); await supabase.rpc("seed_sample_staff", { p_gym: ctx.gymId }); await supabase.rpc("seed_sample_phase7", { p_gym: ctx.gymId }); }
  revalidatePath("/admin", "layout");
  return error ? { error: error.message } : { ok: "Sample data loaded." };
}

export async function wipeSample(): Promise<R> {
  const ctx = await requireContext(["owner"]);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("wipe_sample_data", { p_gym: ctx.gymId });
  revalidatePath("/admin", "layout");
  return error ? { error: error.message } : { ok: `Removed ${(data as { people_removed: number }).people_removed} sample people and their history. Your real data wasn't touched.` };
}

/**
 * Saves the gym's workout levels (top first). Rows with a key keep it, so renaming and reordering keep every score.
 * A level taken off the list that has scores (or versions in workouts) stays as retired: old scores keep its name,
 * but members can't pick it. One that was never used is simply gone.
 */
export async function saveLevels(rows: { key: string | null; name: string }[]): Promise<R & { levels?: Level[] }> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const list = (Array.isArray(rows) ? rows : []).map((r) => ({ key: typeof r?.key === "string" ? r.key : null, name: String(r?.name ?? "").trim().replace(/\s+/g, " ") }));
  if (!list.length) return { error: "Keep at least one level." };
  if (list.length > MAX_LEVELS) return { error: `Up to ${MAX_LEVELS} levels.` };
  if (list.some((r) => !r.name)) return { error: "Give every level a name (or remove the empty one)." };
  if (list.some((r) => r.name.length > 24)) return { error: "Level names can be up to 24 letters." };
  const lower = list.map((r) => r.name.toLowerCase());
  const twice = lower.find((n, i) => lower.indexOf(n) !== i);
  if (twice) return { error: `Two levels are called "${list[lower.indexOf(twice)].name}". Give each its own name.` };
  const current = gymLevels(ctx.settings.rules);
  const known = new Set(current.map((l) => l.key));
  const next: Level[] = [];
  for (const r of list) {
    const key = r.key && known.has(r.key) && !next.some((l) => l.key === r.key) ? r.key : levelKeyFor(r.name, [...current, ...next]);
    next.push({ key, name: r.name });
  }
  const gone = current.filter((l) => !next.some((n) => n.key === l.key));
  let kept: Level[] = [];
  if (gone.length) {
    const { data: usage, error: uErr } = await supabase.rpc("level_usage", { p_gym: ctx.gymId });
    if (uErr) return { error: uErr.message };
    const used = new Map(((usage ?? []) as { level: string; scores: number; workouts: number }[]).map((u) => [u.level, Number(u.scores) + Number(u.workouts)]));
    kept = gone.filter((l) => (used.get(l.key) ?? 0) > 0).map((l) => ({ key: l.key, name: l.name, retired: true }));
  }
  const rules: Record<string, unknown> = { ...ctx.settings.rules, levels: [...next, ...kept] };
  for (const k of ["level_rx", "level_scaled", "level_foundations"]) delete rules[k];
  const { error } = await supabase.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  const newly = kept.filter((l) => !current.find((c) => c.key === l.key)?.retired);
  return {
    ok: newly.length ? `Saved. ${newly.map((l) => l.name).join(" and ")} ${newly.length === 1 ? "has" : "have"} scores, so ${newly.length === 1 ? "it stays" : "they stay"} on old results but members can't pick ${newly.length === 1 ? "it" : "them"}.` : "Levels saved",
    levels: [...next, ...kept],
  };
}
