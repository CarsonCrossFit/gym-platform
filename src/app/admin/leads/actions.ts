"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireContext, ADMIN, DESK, STAFF } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { afterNewLead, deliverScheduled, applyPendingRewards } from "@/lib/crm";
import { sendSms } from "@/lib/sms";
import { sendEmail } from "@/lib/email";
import { emailHtml } from "@/lib/crm-text";
import { leadKey } from "@/lib/lead-key";
import { addDays, localDate } from "@/lib/time";

type R = { error?: string; ok?: string };
const refresh = () => { revalidatePath("/admin/leads", "layout"); revalidatePath("/admin/tasks"); revalidatePath("/admin", "page"); };
const blocked = (d: unknown) => (d && typeof d === "object" && (d as { ok?: boolean }).ok === false ? (d as { message?: string }).message ?? "That didn't work." : null);
const soon = (gymId: string) => after(async () => { try { await deliverScheduled(gymId); await applyPendingRewards(gymId); } catch (e) { console.error(e); } });

async function ownLead(gymId: string, id: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("leads").select("id, gym_id, person_id, stage").eq("id", id).maybeSingle();
  if (!data || data.gym_id !== gymId) throw new Error("Lead not found.");
  return data;
}

/** Front desk: a walk-in, phone call, DM or event lead. */
export async function addLead(_: R | null, fd: FormData): Promise<R & { leadId?: string }> {
  const ctx = await requireContext(DESK);
  const s = (k: string) => String(fd.get(k) || "").trim();
  const supabase = await supabaseServer();
  const consent = fd.get("sms_opt_in") === "on";
  const { data, error } = await supabase.rpc("submit_lead", {
    p_gym: ctx.gymId,
    p_data: {
      first_name: s("first_name"), last_name: s("last_name"), email: s("email"), phone: s("phone"),
      interest: s("interest"), goal: s("goal"), source: s("source") || "Walk-in", note: s("note"),
      referrer_person_id: s("referrer_person_id") || null, owner_user_id: s("owner_user_id") || null,
      sms_opt_in: consent, email_opt_in: fd.get("email_opt_in") === "on", consent_source: `told ${ctx.role === "owner" ? "the owner" : "front desk"} (${s("source") || "walk-in"})`,
      send_welcome: fd.get("send_welcome") === "on",
    },
  });
  if (error) return { error: error.message };
  const msg = blocked(data);
  if (msg) return { error: msg };
  const r = data as { lead_id?: string; person_id?: string; existing_member?: boolean; created?: boolean };
  if (r.existing_member) return { error: "That person is already a member. We added a note to their profile." };
  after(() => afterNewLead(r, ctx.gymId));
  refresh();
  return { ok: r.created ? "Lead added." : "They were already in the system, so we updated their lead.", leadId: r.lead_id };
}

export async function moveLead(leadId: string, stage: string, reason?: string): Promise<R> {
  const ctx = await requireContext(DESK);
  await ownLead(ctx.gymId, leadId);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("move_lead", { p_lead: leadId, p_stage: stage, p_reason: reason ?? null });
  if (error) return { error: error.message };
  const msg = blocked(data);
  if (msg) return { error: msg };
  refresh();
  return { ok: "Moved." };
}

export async function assignOwner(leadId: string, userId: string | null): Promise<R> {
  const ctx = await requireContext(DESK);
  await ownLead(ctx.gymId, leadId);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("leads").update({ owner_user_id: userId || null, updated_at: new Date().toISOString() }).eq("id", leadId);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

export async function updateLeadInfo(leadId: string, _: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(DESK);
  await ownLead(ctx.gymId, leadId);
  const supabase = await supabaseServer();
  const s = (k: string) => String(fd.get(k) || "").trim() || null;
  const { error } = await supabase.from("leads").update({ interest: s("interest"), goal: s("goal"), source: s("source") ?? "Other", best_time: s("best_time"), updated_at: new Date().toISOString() }).eq("id", leadId);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

/** One-tap call log (and other contact). First outbound contact moves New -> Contacted. */
export async function logContact(personId: string, kind: "call" | "text" | "email" | "note", body: string, outcome?: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("log_contact", { p_person: personId, p_kind: kind, p_body: body, p_outcome: outcome ?? null, p_direction: "out" });
  if (error) return { error: error.message };
  refresh();
  revalidatePath(`/admin/people/${personId}`);
  return { ok: kind === "call" ? "Call logged." : kind === "note" ? "Note added." : "Logged." };
}

/** Sends a text (Twilio) or email (Resend) now, and logs it. */
export async function sendMessage(personId: string, channel: "sms" | "email", body: string, subject?: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("people").select("gym_id, phone, email, sms_opt_in").eq("id", personId).single();
  if (!p || p.gym_id !== ctx.gymId) return { error: "Person not found." };
  if (!body.trim()) return { error: "Write a message first." };
  let sent = false;
  if (channel === "sms") {
    if (!p.phone) return { error: "No phone number on file." };
    if (!p.sms_opt_in) return { error: "They haven't agreed to texts. Call them, or ask them to text the gym first." };
    if (!process.env.TWILIO_ACCOUNT_SID) return { error: "Texting from the app turns on in Phase 5. For now, use \"Text from my phone\"." };
    sent = await sendSms(p.phone, body, true);
  } else {
    if (!p.email) return { error: "No email on file." };
    if (!process.env.RESEND_API_KEY) return { error: "Email isn't connected yet (Settings > Connections). Use \"Email from my phone\" for now." };
    sent = await sendEmail(p.email, subject || ctx.gymName, emailHtml(body));
  }
  if (!sent) return { error: "It didn't send. Check the number or email and try again." };
  const supabase = await supabaseServer();
  await supabase.rpc("log_contact", { p_person: personId, p_kind: channel === "sms" ? "text" : "email", p_body: subject ? `${subject}\n\n${body}` : body, p_outcome: "sent", p_direction: "out" });
  refresh();
  return { ok: "Sent." };
}

export async function setFollowUp(personId: string, due: string | null, note?: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_follow_up", { p_person: personId, p_due: due, p_note: note ?? null, p_assignee: null });
  if (error) return { error: error.message };
  refresh();
  return { ok: due ? "Follow-up set." : "Follow-up cleared." };
}

export async function snoozeTask(taskId: string, days: number): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data: t } = await supabase.from("activities").select("id, gym_id, person_id, due_at, task_type").eq("id", taskId).single();
  if (!t || t.gym_id !== ctx.gymId) return { error: "Task not found." };
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const due = addDays(localDate(new Date(), tz), days);
  const at = new Date(new Date(t.due_at ?? Date.now()).getTime() + days * 86400000);
  await supabase.from("activities").update({ due_at: at.toISOString() }).eq("id", taskId);
  if (t.task_type === "follow_up") await supabase.from("leads").update({ next_follow_up: due }).eq("person_id", t.person_id);
  refresh();
  return { ok: "Snoozed." };
}

export async function completeTask(taskId: string): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data: t } = await supabase.from("activities").select("id, gym_id, person_id, task_type").eq("id", taskId).single();
  if (!t || t.gym_id !== ctx.gymId) return { error: "Task not found." };
  await supabase.from("activities").update({ done_at: new Date().toISOString() }).eq("id", taskId);
  if (t.task_type === "follow_up") await supabase.from("leads").update({ next_follow_up: null }).eq("person_id", t.person_id);
  refresh();
  return { ok: "Done." };
}

export async function addTask(personId: string | null, body: string, due: string): Promise<R> {
  const ctx = await requireContext(STAFF);
  if (!body.trim()) return { error: "What needs doing?" };
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const supabase = await supabaseServer();
  if (!personId) return { error: "Pick a person." };
  const { zonedTime } = await import("@/lib/time");
  const { error } = await supabase.from("activities").insert({
    gym_id: ctx.gymId, person_id: personId, kind: "task", body: body.trim(), due_at: zonedTime(due, "09:00", tz).toISOString(),
    assigned_to: ctx.userId, task_type: "custom", created_by: ctx.userId,
  });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Task added." };
}

export async function recordOffer(leadId: string, planId: string | null, outcome: "joined" | "thinking" | "not_now", note: string, reason?: string): Promise<R> {
  const ctx = await requireContext(DESK);
  await ownLead(ctx.gymId, leadId);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("record_offer", { p_lead: leadId, p_plan: planId || null, p_outcome: outcome, p_note: note, p_reason: reason ?? null });
  if (error) return { error: error.message };
  const msg = blocked(data);
  if (msg) return { error: msg };
  refresh();
  return { ok: outcome === "thinking" ? "Saved. We set a follow-up for 2 days from now." : "Saved." };
}

export async function markIntro(appointmentId: string, status: "attended" | "no_show" | "booked"): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("mark_intro", { p_appointment: appointmentId, p_status: status });
  if (error) return { error: error.message };
  soon(ctx.gymId);
  refresh();
  return { ok: status === "attended" ? "Marked as showed." : status === "no_show" ? "Marked as a no-show. We'll send a rebook text." : "Reset." };
}

/** Staff books (or rebooks) an intro for a lead. */
export async function bookIntroFor(personId: string, resourceId: string, startsAt: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: old } = await supabase.from("appointments").select("id").eq("person_id", personId).eq("kind", "intro").eq("status", "booked").gt("starts_at", new Date().toISOString());
  for (const a of old ?? []) await supabase.rpc("cancel_appointment", { p_appointment: a.id });
  const { data, error } = await supabase.rpc("book_appointment", { p_resource: resourceId, p_person: personId, p_starts_at: startsAt, p_source: "desk" });
  if (error) return { error: error.message };
  const msg = blocked(data);
  if (msg) return { error: msg };
  soon(ctx.gymId);
  refresh();
  return { ok: "Intro booked. They'll get a confirmation and reminders." };
}

export async function cancelIntro(appointmentId: string): Promise<R> {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("cancel_appointment", { p_appointment: appointmentId });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Intro cancelled. We set a follow-up to rebook." };
}

/** Open slots for the staff intro picker. */
export async function introSlots(resourceId: string, day: string) {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("appointment_slots", { p_resource: resourceId, p_day: day });
  return ((data ?? []) as { starts_at: string; available: boolean; reason: string | null }[]).filter((s) => s.reason !== "past");
}

/* ---------------- Settings ---------------- */
export async function saveLeadSettings(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const mode = String(fd.get("lead_owner_mode") || "round_robin");
  const pool = fd.getAll("lead_owner_pool").map(String).filter(Boolean);
  const kind = String(fd.get("referral_reward_kind") || "credit");
  const amt = Math.round(Number(String(fd.get("referral_reward") || "50").replace(/[^0-9.]/g, "")) * 100) || 0;
  const rules = {
    ...ctx.settings.rules,
    lead_owner_mode: mode,
    lead_owner_user_id: String(fd.get("lead_owner_user_id") || ""),
    lead_owner_pool: pool as unknown as string,
    referral_reward_kind: kind,
    referral_reward_cents: amt,
  };
  const { error } = await supabase.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

export async function saveTemplate(id: string, _: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const body = String(fd.get("body") || "").trim();
  if (!body) return { error: "The message can't be empty." };
  const { error } = await supabase.from("message_templates").update({
    body, subject: String(fd.get("subject") || "").trim() || null, is_active: fd.get("is_active") === "on", updated_at: new Date().toISOString(),
  }).eq("id", id).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

export async function rotateLeadKey(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  await leadKey(ctx.gymId, true);
  refresh();
  return { ok: "New key made. Update it anywhere you pasted the old link (Zapier, Facebook)." };
}
