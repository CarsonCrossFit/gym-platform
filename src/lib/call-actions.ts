"use server";
import { revalidatePath } from "next/cache";
import { requireContext, STAFF, ADMIN } from "./context";
import { supabaseAdmin } from "./supabase/server";
import { e164 } from "./sms";
import { has } from "./plan";
import { gymVoice, placeCall, configureVoice, hook } from "./calls";
import { RING_CHOICES } from "./call-rules";
import { prettyPhone } from "./utils";

type R = { ok?: string; error?: string } | null;

/** What the call sheet needs: your own phone (saved from last time) and the gym number calls come from. */
export async function callSetup(): Promise<{ myPhone: string; gymNumber: string | null; ready: boolean }> {
  const ctx = await requireContext(STAFF);
  const [{ data: mine }, v] = await Promise.all([
    supabaseAdmin().from("call_phones").select("phone").eq("gym_id", ctx.gymId).eq("user_id", ctx.userId).maybeSingle(),
    gymVoice(ctx.gymId),
  ]);
  return { myPhone: mine?.phone ? prettyPhone(mine.phone) : "", gymNumber: v.number ? prettyPhone(v.number) : null, ready: v.rules.on && !!v.creds && !!v.number && has(ctx.account, "calls") };
}

async function saveMyPhone(gymId: string, userId: string, phone: string) {
  const admin = supabaseAdmin();
  const { data } = await admin.from("call_phones").select("ring_incoming").eq("gym_id", gymId).eq("user_id", userId).maybeSingle();
  await admin.from("call_phones").upsert({ gym_id: gymId, user_id: userId, phone, ring_incoming: data?.ring_incoming ?? false, updated_at: new Date().toISOString() });
}

/** Click to call: rings your phone first; press 1 and Twilio calls the person from the gym number. */
export async function startCall(personId: string, myPhoneInput: string): Promise<{ id?: string; error?: string }> {
  const ctx = await requireContext(STAFF);
  if (!has(ctx.account, "calls")) return { error: "Phone calls aren't part of this gym's plan." };
  const myPhone = e164(myPhoneInput);
  if (!myPhone) return { error: "Enter your own phone number (10 digits) so we can ring you first." };
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("people").select("id, gym_id, phone, archived_at").eq("id", personId).maybeSingle();
  if (!p || p.gym_id !== ctx.gymId) return { error: "Person not found." };
  const to = e164(p.phone);
  if (!to) return { error: "They don't have a valid phone number." };
  if (to === myPhone) return { error: "That's the same number you're calling." };
  const v = await gymVoice(ctx.gymId);
  if (!v.rules.on) return { error: "Phone calls are off. Turn them on in Settings > Phone calls." };
  await saveMyPhone(ctx.gymId, ctx.userId, myPhone);
  const { data: call, error } = await admin.from("calls").insert({
    gym_id: ctx.gymId, person_id: p.id, direction: "out", from_number: v.number, to_number: to, staff_user_id: ctx.userId, staff_phone: myPhone, status: "calling_you",
  }).select("id").single();
  if (error || !call) return { error: error?.message ?? "Couldn't start the call." };
  const r = await placeCall(v, myPhone, hook("bridge", { c: call.id }), hook("status", { c: call.id, leg: "you" }), 25);
  if ("error" in r) {
    await admin.from("calls").update({ status: "failed", outcome: "failed", finished_at: new Date().toISOString() }).eq("id", call.id);
    return { error: r.error };
  }
  await admin.from("calls").update({ call_sid: r.sid }).eq("id", call.id);
  return { id: call.id };
}

/** Settings > Phone calls: "Call my phone" to check everything is wired up. */
export async function testCall(myPhoneInput: string): Promise<{ ok?: string; error?: string }> {
  const ctx = await requireContext(ADMIN);
  const myPhone = e164(myPhoneInput);
  if (!myPhone) return { error: "Enter your phone number first." };
  const v = await gymVoice(ctx.gymId);
  const admin = supabaseAdmin();
  const { data: call } = await admin.from("calls").insert({
    gym_id: ctx.gymId, direction: "out", from_number: v.number, to_number: myPhone, staff_user_id: ctx.userId, staff_phone: myPhone, status: "test",
  }).select("id").single();
  if (!call) return { error: "Couldn't start the test." };
  const r = await placeCall(v, myPhone, hook("test", { c: call.id }), hook("status", { c: call.id, leg: "test" }), 25);
  if ("error" in r) {
    await admin.from("calls").update({ outcome: "failed", finished_at: new Date().toISOString() }).eq("id", call.id);
    return { error: r.error };
  }
  await admin.from("calls").update({ call_sid: r.sid }).eq("id", call.id);
  return { ok: `Calling ${prettyPhone(myPhone)} from ${prettyPhone(v.number ?? "")} now.` };
}

/** Settings > Phone calls: on/off, who rings, voicemail greeting, missed-call text, recording. */
export async function saveCallSettings(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (!has(ctx.account, "calls")) return { error: "Phone calls aren't part of this gym's plan." };
  const admin = supabaseAdmin();
  const { data: st } = await admin.from("gym_settings").select("rules").eq("gym_id", ctx.gymId).single();
  const before = (st?.rules ?? {}) as Record<string, unknown>;
  const on = fd.get("calls_on") === "on";
  const ring = Number(fd.get("calls_ring_seconds"));
  const forwardRaw = String(fd.get("calls_forward") ?? "").trim();
  const forward = forwardRaw ? e164(forwardRaw) : "";
  if (forward === null) return { error: "The extra number to ring isn't a valid phone number." };
  const greeting = String(fd.get("calls_greeting") ?? "").trim().slice(0, 600);
  const textBody = String(fd.get("calls_text_back_body") ?? "").trim().slice(0, 320);
  // staff phones: phone_<user id> and ring_<user id>
  const staff: { user_id: string; phone: string | null; ring_incoming: boolean }[] = [];
  for (const [k, val] of fd.entries()) {
    const m = k.match(/^phone_([0-9a-f-]{36})$/);
    if (!m) continue;
    const raw = String(val).trim();
    const phone = raw ? e164(raw) : null;
    if (raw && !phone) return { error: `"${raw}" isn't a valid phone number.` };
    staff.push({ user_id: m[1], phone, ring_incoming: fd.get(`ring_${m[1]}`) === "on" });
  }
  const { data: members } = await admin.from("gym_users").select("user_id").eq("gym_id", ctx.gymId);
  const ok = new Set((members ?? []).map((u) => u.user_id as string));
  for (const s of staff) {
    if (!ok.has(s.user_id)) continue;
    if (s.ring_incoming && !s.phone) return { error: "Add a phone number for everyone who rings for incoming calls." };
    await admin.from("call_phones").upsert({ gym_id: ctx.gymId, user_id: s.user_id, phone: s.phone, ring_incoming: s.ring_incoming, updated_at: new Date().toISOString() });
  }
  const rules = {
    ...before,
    calls_on: on,
    calls_ring_seconds: (RING_CHOICES as readonly number[]).includes(ring) ? ring : 20,
    calls_forward: forward ?? "",
    calls_greeting: greeting,
    calls_text_back: fd.get("calls_text_back") === "on",
    calls_text_back_body: textBody,
    calls_record: fd.get("calls_record") === "on",
  };
  const { error } = await admin.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout");
  revalidatePath("/coach", "layout");
  // point the gym number at the app when calls go on (and put it back when they go off)
  if (on || before.calls_on === true) {
    const r = await configureVoice(ctx.gymId, on);
    if (!r.ok) return on ? { error: `Saved, but ${r.message.charAt(0).toLowerCase()}${r.message.slice(1)}` } : { ok: `Saved. ${r.message}` };
    return { ok: `Saved. ${r.message}` };
  }
  return { ok: "Saved." };
}
