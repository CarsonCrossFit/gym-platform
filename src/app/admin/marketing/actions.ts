"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { deliverQueued } from "@/lib/messaging";
import { cleanFilter, type SegmentFilter, type Step } from "@/lib/comms-text";
import { zonedTime } from "@/lib/time";

export type R = { error?: string; ok?: string };
const blockedMsg = (d: unknown) => (d && typeof d === "object" && (d as { ok?: boolean }).ok === false ? (d as { message?: string }).message ?? "That didn't work." : null);
const refresh = () => revalidatePath("/admin/marketing", "layout");
const flush = (gymId: string) => after(async () => { try { await deliverQueued({ gymId, limit: 1000 }); } catch (e) { console.error(e); } });

// ---------------------------------------------------------------- segments
export async function previewSegment(filter: SegmentFilter, channel?: string) {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("segment_preview", { p_gym: ctx.gymId, p_filter: cleanFilter(filter), p_channel: channel ?? null, p_limit: 8 });
  if (error) return { total: 0, reachable: null, sample: [], error: error.message };
  return data as { total: number; reachable: number | null; sample: { id: string; first_name: string; last_name: string; status: string; risk: string }[] };
}

export async function saveSegment(id: string | null, name: string, filter: SegmentFilter): Promise<R & { id?: string }> {
  const ctx = await requireContext(ADMIN);
  if (!name.trim()) return { error: "Give the segment a name." };
  const supabase = await supabaseServer();
  const row = { name: name.trim(), filter: cleanFilter(filter), updated_at: new Date().toISOString() };
  const { data, error } = id
    ? await supabase.from("segments").update(row).eq("id", id).select("id").single()
    : await supabase.from("segments").insert({ ...row, gym_id: ctx.gymId, created_by: ctx.userId }).select("id").single();
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved.", id: data.id };
}

export async function deleteSegment(id: string) {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  await supabase.from("segments").delete().eq("id", id);
  refresh();
  redirect("/admin/marketing?tab=segments");
}

// ---------------------------------------------------------------- campaigns
export async function newCampaign(segmentId?: string) {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("campaigns").insert({
    gym_id: ctx.gymId, name: `Campaign ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, channel: "sms", body: "", segment_id: segmentId ?? null, created_by: ctx.userId,
  }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/admin/marketing/campaigns/${data.id}`);
}

export type CampaignDraft = { name: string; channel: "sms" | "email" | "push"; subject: string; body: string; segment_id: string | null };
export async function saveCampaign(id: string, d: CampaignDraft): Promise<R> {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("campaigns").update({
    name: d.name.trim() || "Untitled campaign", channel: d.channel, subject: d.subject || null, body: d.body, segment_id: d.segment_id || null, updated_at: new Date().toISOString(),
  }).eq("id", id).in("status", ["draft", "scheduled"]);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Draft saved." };
}

export async function testCampaign(id: string, d: CampaignDraft, personId: string): Promise<R> {
  await requireContext(ADMIN);
  const s = await saveCampaign(id, d);
  if (s.error) return s;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("campaign_test", { p_campaign: id, p_person: personId });
  if (error) return { error: error.message };
  const b = blockedMsg(data);
  if (b) return { error: b };
  await deliverQueued({ ids: [(data as { id: string }).id] });
  const { data: row } = await supabase.from("activities").select("status, error").eq("id", (data as { id: string }).id).single();
  if (row?.status === "sent") return { ok: "Test sent. Check your phone or inbox." };
  return { ok: `Test saved but not sent: ${row?.error ?? row?.status}.` };
}

/** sendAt: "YYYY-MM-DDTHH:mm" in the gym's time zone, or null to send now. */
export async function launchCampaign(id: string, d: CampaignDraft, sendAt: string | null): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const s = await saveCampaign(id, d);
  if (s.error) return s;
  let at: string | null = null;
  if (sendAt) {
    const [ymd, hhmm] = sendAt.split("T");
    const when = zonedTime(ymd, hhmm, ctx.settings.contact.timezone || "America/Los_Angeles");
    if (!(when.getTime() > Date.now() + 60000)) return { error: "Pick a time in the future." };
    at = when.toISOString();
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("launch_campaign", { p_campaign: id, p_send_at: at });
  if (error) return { error: error.message };
  const b = blockedMsg(data);
  if (b) return { error: b };
  flush(ctx.gymId);
  refresh();
  const r = data as { recipients?: number; scheduled?: string };
  return { ok: r.scheduled ? "Scheduled." : `Sending to ${r.recipients} ${r.recipients === 1 ? "person" : "people"}.` };
}

export async function cancelSchedule(id: string): Promise<R> {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  await supabase.from("campaigns").update({ status: "draft", send_at: null }).eq("id", id).eq("status", "scheduled");
  refresh();
  return { ok: "Back to draft." };
}

export async function deleteCampaign(id: string) {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  await supabase.from("campaigns").delete().eq("id", id).in("status", ["draft", "scheduled", "cancelled"]);
  refresh();
  redirect("/admin/marketing");
}

// ---------------------------------------------------------------- automations
export async function toggleAutomation(id: string, enabled: boolean): Promise<R> {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("automations").update({ enabled, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { error: error.message };
  if (!enabled) await supabase.from("automation_runs").update({ status: "stopped", finished_at: new Date().toISOString() }).eq("automation_id", id).eq("status", "active");
  refresh();
  return { ok: enabled ? "Turned on." : "Turned off." };
}

export type AutomationDraft = { name: string; description: string; trigger: string; trigger_config: Record<string, unknown>; steps: Step[]; is_marketing: boolean };

function checkSteps(steps: Step[]) {
  for (const [i, s] of steps.entries()) {
    const n = `Step ${i + 1}`;
    if (s.type === "send" && !s.body?.trim()) return `${n}: write the message.`;
    if (s.type === "send" && s.channel === "email" && !s.subject?.trim()) return `${n}: add an email subject.`;
    if (s.type === "wait" && !((s.days ?? 0) + (s.hours ?? 0) + (s.minutes ?? 0) > 0)) return `${n}: set how long to wait.`;
    if (s.type === "task" && !s.title?.trim()) return `${n}: name the task.`;
    if (s.type === "tag" && !s.add?.trim() && !s.remove?.trim()) return `${n}: pick a tag.`;
  }
  return null;
}

export async function saveAutomation(id: string, d: AutomationDraft): Promise<R> {
  await requireContext(ADMIN);
  if (!d.name.trim()) return { error: "Give it a name." };
  const bad = checkSteps(d.steps);
  if (bad) return { error: bad };
  if (d.trigger === "tag_added" && !String(d.trigger_config.tag ?? "").trim()) return { error: "Pick the tag that starts it." };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("automations").update({
    name: d.name.trim(), description: d.description.trim() || null, trigger: d.trigger, trigger_config: d.trigger_config, steps: d.steps,
    is_marketing: d.is_marketing, updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

export async function newAutomation() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("automations").insert({
    gym_id: ctx.gymId, name: "New automation", trigger: "member_joined",
    steps: [{ type: "send", channel: "sms", body: "Hi {first_name}! " }], enabled: false,
  }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/admin/marketing/automations/${data.id}`);
}

export async function deleteAutomation(id: string) {
  await requireContext(ADMIN);
  const supabase = await supabaseServer();
  await supabase.from("automations").delete().eq("id", id).is("key", null);
  refresh();
  redirect("/admin/marketing?tab=automations");
}

/** Fast-forward test: runs every step now on one person (waits skipped), then sends what it queued. */
export async function testAutomation(id: string, d: AutomationDraft, personId: string) {
  await requireContext(ADMIN);
  const s = await saveAutomation(id, d);
  if (s.error) return { error: s.error };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("test_automation", { p_automation: id, p_person: personId });
  if (error) return { error: error.message };
  const r = data as { run_id: string; log: { day: number; did: string }[] };
  const { data: queued } = await supabase.from("activities").select("id").eq("run_id", r.run_id).eq("status", "queued");
  if (queued?.length) await deliverQueued({ ids: queued.map((q) => q.id) });
  const { data: sent } = await supabase.from("activities").select("kind, subject, body, status, error").eq("run_id", r.run_id).in("kind", ["text", "email", "app", "push"]).order("created_at");
  return { ok: "Test finished.", log: r.log, messages: sent ?? [] };
}

// ---------------------------------------------------------------- landing pages + events
export type PageDraft = {
  slug: string; title: string; headline: string; subhead: string; bullets: string[]; details: string; image_url: string; cta_label: string;
  success_message: string; interest: string; tag: string; event_id: string | null; ask_phone: boolean; is_active: boolean;
};
export async function savePage(id: string | null, d: PageDraft): Promise<R & { id?: string }> {
  const ctx = await requireContext(ADMIN);
  const slug = d.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) return { error: "Add a web address (like free-bootcamp)." };
  if (!d.title.trim() || !d.headline.trim()) return { error: "Add a title and a headline." };
  if (d.image_url && !/^https:\/\//.test(d.image_url)) return { error: "The image link should start with https://" };
  const supabase = await supabaseServer();
  const row = {
    slug, title: d.title.trim(), headline: d.headline.trim(), subhead: d.subhead.trim() || null, bullets: d.bullets.map((b) => b.trim()).filter(Boolean),
    details: d.details.trim() || null, image_url: d.image_url.trim() || null, cta_label: d.cta_label.trim() || "Save my spot",
    success_message: d.success_message.trim() || null, interest: d.interest.trim() || null, tag: d.tag.trim().toLowerCase() || null,
    event_id: d.event_id || null, ask_phone: d.ask_phone, is_active: d.is_active, updated_at: new Date().toISOString(),
  };
  const { data, error } = id
    ? await supabase.from("landing_pages").update(row).eq("id", id).select("id").single()
    : await supabase.from("landing_pages").insert({ ...row, gym_id: ctx.gymId }).select("id").single();
  if (error) return { error: error.code === "23505" ? "Another page already uses that web address." : error.message };
  refresh();
  return { ok: "Saved.", id: data.id };
}

export type EventDraft = { name: string; description: string; starts_on: string; ends_on: string; capacity: string; guest_passes: string; tag: string; is_active: boolean };
export async function saveEvent(id: string | null, d: EventDraft): Promise<R & { id?: string }> {
  const ctx = await requireContext(ADMIN);
  if (!d.name.trim()) return { error: "Name the event." };
  if (!d.starts_on || !d.ends_on || d.ends_on < d.starts_on) return { error: "Check the dates: it has to end on or after the day it starts." };
  const supabase = await supabaseServer();
  const row = {
    name: d.name.trim(), description: d.description.trim() || null, starts_on: d.starts_on, ends_on: d.ends_on,
    capacity: d.capacity ? Math.max(1, Number(d.capacity)) : null, guest_passes: Math.max(0, Number(d.guest_passes || 0)),
    tag: d.tag.trim().toLowerCase() || null, is_active: d.is_active,
  };
  const { data, error } = id
    ? await supabase.from("events").update(row).eq("id", id).select("id").single()
    : await supabase.from("events").insert({ ...row, gym_id: ctx.gymId }).select("id").single();
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved.", id: data.id };
}
