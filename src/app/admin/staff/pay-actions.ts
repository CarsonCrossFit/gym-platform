"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { zonedTime } from "@/lib/time";

export type R = { ok?: string; error?: string } | null;
type Blocked = { ok?: boolean; code?: string; message?: string };

const refresh = (personId?: string) => {
  revalidatePath("/admin/staff");
  if (personId) revalidatePath(`/admin/staff/${personId}`);
  revalidatePath("/coach/hours");
};

/* ---------- Payroll ---------- */
export async function approvePeriod(day: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("approve_period", { p_gym: ctx.gymId, p_day: day });
  if (error) return { error: error.message };
  const r = data as Blocked;
  if (!r?.ok) return { error: r?.message ?? "Couldn't approve." };
  refresh();
  return { ok: "Approved. The numbers are locked until you reopen the period." };
}

export async function reopenPeriod(day: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("reopen_period", { p_gym: ctx.gymId, p_day: day });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Reopened. Hours can be changed again." };
}

export async function markExported(day: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("mark_period_exported", { p_gym: ctx.gymId, p_day: day });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Marked as sent to payroll." };
}

/* ---------- Hours ---------- */
export async function reviewTime(ids: string[], approve: boolean): Promise<R> {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("review_time", { p_ids: ids, p_approve: approve });
  if (error) return { error: error.message };
  refresh();
  const n = Number(data ?? 0);
  return { ok: `${n} ${n === 1 ? "entry" : "entries"} ${approve ? "approved" : "rejected"}` };
}

/** Adds hours. Staff add their own (they wait for approval); owner and managers can add for anyone. */
export async function addHours(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const admin = ctx.role === "owner" || ctx.role === "manager";
  const personId = admin ? String(fd.get("person_id") || ctx.personId || "") : ctx.personId;
  if (!personId) return { error: "Your login isn't linked to a staff profile yet. Ask the owner." };
  const day = String(fd.get("work_date") || "");
  const start = String(fd.get("start") || ""), end = String(fd.get("end") || "");
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Pick the day." };
  const row: Record<string, unknown> = {
    gym_id: ctx.gymId, person_id: personId, work_type: String(fd.get("work_type") || "admin"), source: "manual", work_date: day,
    note: String(fd.get("note") || "").trim() || null, status: admin ? "approved" : "pending",
  };
  if (start && end) {
    row.started_at = zonedTime(day, start, tz).toISOString();
    row.ended_at = zonedTime(day, end, tz).toISOString();
  } else {
    const h = Number(fd.get("hours") || 0);
    if (!(h > 0 && h <= 24)) return { error: "Enter a start and end time, or the number of hours." };
    row.minutes = Math.round(h * 60);
  }
  const { error } = await supabase.from("time_entries").insert(row);
  if (error) return { error: error.message.includes("row-level") ? "You can only add your own hours." : error.message };
  refresh(personId);
  return { ok: admin ? "Hours added" : "Sent for approval" };
}

export async function deleteEntry(id: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error, count } = await supabase.from("time_entries").delete({ count: "exact" }).eq("id", id);
  if (error) return { error: error.message };
  if (!count) return { error: "That entry can't be removed (it came from the schedule, or it's already approved)." };
  refresh();
  return { ok: "Removed" };
}

export async function clock(clockIn: boolean, workType = "admin"): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("clock", { p_gym: ctx.gymId, p_in: clockIn, p_work_type: workType, p_note: null });
  if (error) return { error: error.message };
  const r = data as Blocked & { minutes?: number };
  if (!r?.ok) return { error: r?.message ?? "Couldn't clock." };
  refresh();
  return { ok: clockIn ? "Clocked in" : `Clocked out${r.minutes ? ` (${Math.floor(r.minutes / 60)}h ${r.minutes % 60}m)` : ""}. Sent for approval.` };
}

/* ---------- Settings ---------- */
export async function savePaySettings(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const rules: Record<string, unknown> = { ...ctx.settings.rules };
  const freq = String(fd.get("pay_frequency") || "biweekly");
  if (!["weekly", "biweekly", "semimonthly", "monthly"].includes(freq)) return { error: "Pick how often you pay." };
  rules.pay_frequency = freq;
  const anchor = String(fd.get("pay_period_anchor") || "");
  if (anchor && !/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return { error: "Pick the first day of a pay period." };
  rules.pay_period_anchor = anchor || "2026-01-05";
  for (const k of ["xero_sales_code", "xero_refunds_code", "xero_fees_code", "xero_clearing_code", "xero_cash_code", "xero_tax_rate", "adp_company_code", "adp_earnings_code"]) {
    rules[k] = String(fd.get(k) ?? "").trim();
  }
  if (ctx.role === "owner") rules.manager_sees_pay = fd.get("manager_sees_pay") === "on";
  const { error } = await supabase.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout");
  return { ok: "Saved" };
}

/* ---------- Staff profile ---------- */
export async function saveProfile(personId: string, _: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const availability: Record<string, string> = {};
  for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
    const v = String(fd.get(`av_${d}`) || "").trim();
    if (v) availability[d] = v;
  }
  const { error } = await supabase.from("staff_profiles").upsert({
    person_id: personId, gym_id: ctx.gymId, title: String(fd.get("title") || "").trim() || null,
    employment: fd.get("employment") === "1099" ? "1099" : "w2", payroll_id: String(fd.get("payroll_id") || "").trim() || null,
    availability, is_active: fd.get("is_active") === "on",
  }, { onConflict: "person_id" });
  if (error) return { error: error.message };
  refresh(personId);
  return { ok: "Saved" };
}

export async function addCert(personId: string, _: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const name = String(fd.get("name") || "").trim();
  if (!name) return { error: "Name the certification (e.g. CPR / First aid)." };
  const { error } = await supabase.from("certifications").insert({
    gym_id: ctx.gymId, person_id: personId, name, issued_on: String(fd.get("issued_on") || "") || null, expires_on: String(fd.get("expires_on") || "") || null,
  });
  if (error) return { error: error.message.includes("row-level") ? "You can only add your own certifications." : error.message };
  refresh(personId);
  return { ok: "Added" };
}

export async function deleteCert(id: string, personId: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("certifications").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh(personId);
  return { ok: "Removed" };
}

export async function addRate(personId: string, _: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const dollars = Number(String(fd.get("rate") || "").replace(/[$,]/g, ""));
  if (!(dollars >= 0) || String(fd.get("rate") || "").trim() === "") return { error: "Enter the rate in dollars." };
  const { error } = await supabase.from("pay_rates").upsert({
    gym_id: ctx.gymId, person_id: personId, work_type: String(fd.get("work_type")), unit: String(fd.get("unit")),
    rate_cents: Math.round(dollars * 100), effective_from: String(fd.get("effective_from") || "") || new Date().toISOString().slice(0, 10),
  }, { onConflict: "person_id,work_type,effective_from" });
  if (error) return { error: error.message.includes("row-level") ? "Only the owner (or a manager allowed to see pay) can set pay rates." : error.message };
  refresh(personId);
  return { ok: "Rate saved" };
}

export async function deleteRate(id: string, personId: string): Promise<R> {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pay_rates").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh(personId);
  return { ok: "Removed" };
}

/** Makes someone without a login (e.g. an imported coach) show up on the team. */
export async function addStaffProfile(personId: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("staff_profiles").upsert({ person_id: personId, gym_id: ctx.gymId }, { onConflict: "person_id", ignoreDuplicates: true });
  if (error) return { error: error.message };
  refresh(personId);
  return { ok: "Added to the team" };
}
