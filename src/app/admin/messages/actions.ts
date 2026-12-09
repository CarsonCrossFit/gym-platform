"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireContext, ADMIN, DESK } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { deliverQueued } from "@/lib/messaging";

export type R = { error?: string; ok?: string };
const blockedMsg = (d: unknown) => (d && typeof d === "object" && (d as { ok?: boolean }).ok === false ? (d as { message?: string }).message ?? "That didn't work." : null);
const refresh = () => { revalidatePath("/admin/messages"); revalidatePath("/admin/people", "layout"); revalidatePath("/admin/leads", "layout"); };

/**
 * Sends a text / email / in-app message to one person right away (inbox, profile, lead page).
 * The database checks consent (STOP, unsubscribes) and records it on their timeline.
 */
export async function sendTo(personId: string, channel: "sms" | "email" | "app", body: string, subject?: string): Promise<R & { status?: string }> {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("send_message", { p_person: personId, p_channel: channel, p_body: body, p_subject: subject ?? null });
  if (error) return { error: error.message };
  const b = blockedMsg(data);
  if (b) return { error: b };
  const id = (data as { id: string }).id;
  await deliverQueued({ ids: [id] });
  const { data: row } = await supabaseAdmin().from("activities").select("status, error").eq("id", id).single();
  refresh();
  if (row?.status === "sent" || row?.status === "delivered") return { ok: "Sent.", status: row.status };
  if (row?.status === "not_sent") return { ok: `Saved, but not sent: ${row.error}.`, status: "not_sent" };
  return { error: `It didn't send: ${row?.error ?? "unknown error"}.`, status: row?.status };
}

export async function markRead(personId: string) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  await supabase.from("conversations").update({ unread: 0 }).eq("person_id", personId).eq("gym_id", ctx.gymId).gt("unread", 0);
}

export async function setConversation(personId: string, patch: { status?: "open" | "done"; assigned_to?: string | null }): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: c } = await supabase.from("conversations").select("id").eq("person_id", personId).maybeSingle();
  const row = { ...patch, ...(patch.status === "done" ? { unread: 0 } : {}) };
  const { error } = c
    ? await supabase.from("conversations").update(row).eq("id", c.id)
    : await supabase.from("conversations").insert({ gym_id: ctx.gymId, person_id: personId, ...row });
  if (error) return { error: error.message };
  refresh();
  return { ok: patch.status === "done" ? "Marked done." : "Saved." };
}

export async function saveReply(id: string | null, title: string, body: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (!title.trim() || !body.trim()) return { error: "Give it a name and a message." };
  const supabase = await supabaseServer();
  const { error } = id
    ? await supabase.from("saved_replies").update({ title: title.trim(), body: body.trim() }).eq("id", id)
    : await supabase.from("saved_replies").insert({ gym_id: ctx.gymId, title: title.trim(), body: body.trim(), sort_order: 99 });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

export async function deleteReply(id: string): Promise<R> {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  await supabase.from("saved_replies").delete().eq("id", id);
  refresh();
  return { ok: "Deleted." };
}

export async function saveMessagingSettings(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const qs = Number(s("quiet_start_hour")), qe = Number(s("quiet_end_hour"));
  if (!(qs >= 12 && qs <= 23) || !(qe >= 5 && qe <= 11)) return { error: "Quiet hours: start between noon and 11 PM, end between 5 and 11 AM." };
  const review = s("google_review_url");
  if (review && !/^https:\/\//.test(review)) return { error: "The Google review link should start with https://" };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("gym_settings").update({
    rules: { ...ctx.settings.rules, quiet_start_hour: qs, quiet_end_hour: qe },
    contact: { ...ctx.settings.contact, sms_number: s("sms_number"), google_review_url: review },
  }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout");
  return { ok: "Saved." };
}

/** Optional: send anything queued now (used after bulk actions). */
export async function flushOutbox() {
  const ctx = await requireContext(DESK);
  after(async () => { try { await deliverQueued({ gymId: ctx.gymId }); } catch (e) { console.error(e); } });
}
