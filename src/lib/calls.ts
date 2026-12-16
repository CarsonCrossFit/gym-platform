import "server-only";
import { siteUrl } from "./site";
import { supabaseAdmin } from "./supabase/server";
import { gymTwilio, e164, twilioApi, twilioAuth, type TwilioCreds } from "./sms";
import { twilioValid } from "./comms-text";
import { deliverQueued } from "./messaging";
import { sendPush } from "./push";
import { callRules, callSummary, type CallRules } from "./call-rules";

// Phone calls through the gym's own Twilio account and number (the one it texts from).
//  - click to call: Twilio rings the staff member's phone, they press 1, then Twilio calls the member from the gym number
//  - incoming calls to the gym number ring the staff who opted in (they press 1 to take it), else voicemail
//  - every call is logged; missed calls and voicemails land in Messages (unread) and can get an automatic text back
// Webhooks live under /api/twilio/voice/*. Each one carries ?c=<call id>, and is checked against that gym's Twilio token.

export type CallRow = {
  id: string; gym_id: string; person_id: string | null; direction: "in" | "out"; from_number: string | null; to_number: string | null;
  staff_user_id: string | null; staff_phone: string | null; status: string; outcome: string | null; call_sid: string | null; member_sid: string | null;
  answered_at: string | null; ended_at: string | null; duration_sec: number | null; recording_sid: string | null; recording_sec: number | null;
  is_voicemail: boolean; transcript: string | null; texted_back_at: string | null; activity_id: string | null; finished_at: string | null; created_at: string;
};

export type GymVoice = { creds: TwilioCreds | null; number: string | null; gymName: string; rules: CallRules; allRules: Record<string, unknown> };

/** The gym's Twilio, its number, name and call settings. */
export async function gymVoice(gymId: string): Promise<GymVoice> {
  const admin = supabaseAdmin();
  const [{ creds }, { data: st }, { data: g }] = await Promise.all([
    gymTwilio(gymId),
    admin.from("gym_settings").select("contact, rules").eq("gym_id", gymId).maybeSingle(),
    admin.from("gyms").select("name").eq("id", gymId).maybeSingle(),
  ]);
  const contact = (st?.contact ?? {}) as { sms_number?: string };
  const allRules = (st?.rules ?? {}) as Record<string, unknown>;
  return { creds, number: e164(contact.sms_number) ?? e164(creds?.from) ?? null, gymName: g?.name ?? "the gym", rules: callRules(allRules), allRules };
}

// ---------- TwiML ----------
const esc = (s: string) => s.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[ch]!);
export const say = (text: string) => `<Say voice="Polly.Joanna">${esc(text)}</Say>`;
export function twiml(inner = "") {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, { headers: { "Content-Type": "text/xml" } });
}
/** A webhook address for Twilio (escaped for use inside TwiML when xml = true). */
export function hook(path: string, params: Record<string, string> = {}, xml = false) {
  const qs = new URLSearchParams(params).toString();
  const u = `${siteUrl()}/api/twilio/voice/${path}${qs ? `?${qs}` : ""}`;
  return xml ? esc(u) : u;
}
export const fill = (text: string, gymName: string) => text.replaceAll("{gym_name}", gymName);
const spoken = (n: string | null) => (n ?? "").replace(/\D/g, "").slice(-10).split("").join(" ");

// ---------- webhooks ----------
/** Twilio's form post for one call (?c=), checked with that gym's auth token. */
export async function voiceForm(req: Request): Promise<{ params: Record<string, string>; ok: boolean; call: CallRow | null }> {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => { params[k] = String(v); });
  const u = new URL(req.url);
  const id = u.searchParams.get("c") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return { params, ok: false, call: null };
  const { data: call } = await supabaseAdmin().from("calls").select("*").eq("id", id).maybeSingle();
  if (!call) return { params, ok: false, call: null };
  const { creds } = await gymTwilio(call.gym_id);
  if (!creds) return { params, ok: process.env.NODE_ENV !== "production" && !params.AccountSid, call: call as CallRow };
  if (params.AccountSid && params.AccountSid !== creds.sid) return { params, ok: false, call: call as CallRow };
  const sig = req.headers.get("x-twilio-signature");
  const urls = [req.url, `${siteUrl()}${u.pathname}${u.search}`];
  const host = req.headers.get("x-forwarded-host");
  if (host) urls.push(`https://${host}${u.pathname}${u.search}`);
  return { params, ok: urls.some((url) => twilioValid(creds.token, sig, url, params)), call: call as CallRow };
}

export async function updateCall(id: string, patch: Partial<CallRow>) {
  await supabaseAdmin().from("calls").update(patch).eq("id", id);
}

// ---------- Twilio REST ----------
async function twilioPost(creds: TwilioCreds, path: string, body: URLSearchParams) {
  const r = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${creds.sid}/${path}`, {
    method: "POST", headers: { Authorization: twilioAuth(creds), "Content-Type": "application/x-www-form-urlencoded" }, body,
  }).catch((e: Error) => ({ ok: false, status: 0, json: async () => ({ message: e.message }) }) as unknown as Response);
  const j = (await r.json().catch(() => ({}))) as { sid?: string; message?: string; voice_url?: string };
  return { ok: r.ok, status: r.status, j };
}

/** Starts a call from the gym number. Twilio fetches `url` for what to do once it's answered. */
export async function placeCall(v: GymVoice, to: string, url: string, statusUrl: string, timeout = 25) {
  if (!v.creds || !v.number) return { error: "Texting and calls aren't connected for this gym yet." };
  const num = e164(to);
  if (!num) return { error: "That phone number isn't valid." };
  const p = new URLSearchParams({ To: num, From: v.number, Url: url, Method: "POST", StatusCallback: statusUrl, StatusCallbackMethod: "POST", Timeout: String(timeout) });
  for (const e of ["initiated", "ringing", "answered", "completed"]) p.append("StatusCallbackEvent", e);
  const r = await twilioPost(v.creds, "Calls.json", p);
  if (!r.ok) return { error: r.j.message ? `Twilio: ${r.j.message}` : `Twilio error ${r.status}` };
  return { sid: r.j.sid ?? null };
}

/** Points the gym number's incoming calls at this app (on), or back to what it was before (off). */
export async function configureVoice(gymId: string, on: boolean): Promise<{ ok: boolean; message: string }> {
  const v = await gymVoice(gymId);
  if (!v.creds || !v.number) return { ok: false, message: "Connect Twilio first (Settings > Stripe, texting & email)." };
  const head = { Authorization: twilioAuth(v.creds) };
  const list = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${v.creds.sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(v.number)}`, { headers: head })
    .then((x) => (x.ok ? x.json() : null)).catch(() => null) as { incoming_phone_numbers?: { sid: string; voice_url?: string | null }[] } | null;
  const pn = list?.incoming_phone_numbers?.[0];
  if (!pn) return { ok: false, message: `Couldn't find ${v.number} in the gym's Twilio account.` };
  const ours = hook("inbound");
  const admin = supabaseAdmin();
  if (on) {
    // remember where calls went before, so turning calls off puts it back
    if (pn.voice_url && pn.voice_url !== ours && pn.voice_url !== v.allRules.calls_prev_voice_url) {
      await admin.from("gym_settings").update({ rules: { ...v.allRules, calls_prev_voice_url: pn.voice_url } }).eq("gym_id", gymId);
    }
    const r = await twilioPost(v.creds, `IncomingPhoneNumbers/${pn.sid}.json`, new URLSearchParams({
      VoiceUrl: ours, VoiceMethod: "POST", StatusCallback: hook("status"), StatusCallbackMethod: "POST",
    }));
    return r.ok ? { ok: true, message: "Calls to the gym number now come through the app." } : { ok: false, message: `Twilio didn't accept the change (${r.j.message ?? r.status}).` };
  }
  const prev = typeof v.allRules.calls_prev_voice_url === "string" ? v.allRules.calls_prev_voice_url : "";
  const r = await twilioPost(v.creds, `IncomingPhoneNumbers/${pn.sid}.json`, new URLSearchParams({ VoiceUrl: prev, StatusCallback: "" }));
  return r.ok ? { ok: true, message: "Calls are off. The gym number is back to how it was." } : { ok: false, message: `Twilio didn't accept the change (${r.j.message ?? r.status}).` };
}

/** The recording's audio from Twilio (media URLs need the account's sign-in). */
export async function recordingAudio(gymId: string, recordingSid: string) {
  const { creds } = await gymTwilio(gymId);
  if (!creds || !/^RE\w+$/.test(recordingSid)) return null;
  const r = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${creds.sid}/Recordings/${recordingSid}.mp3`, { headers: { Authorization: twilioAuth(creds) } }).catch(() => null);
  return r?.ok ? r : null;
}

// ---------- who rings ----------
export async function ringTargets(gymId: string, rules: CallRules) {
  const { data } = await supabaseAdmin().from("call_phones").select("user_id, phone").eq("gym_id", gymId).eq("ring_incoming", true);
  const seen = new Set<string>();
  const out: { phone: string; userId: string | null }[] = [];
  for (const r of [...(data ?? []).map((x) => ({ phone: e164(x.phone), userId: x.user_id as string | null })), { phone: e164(rules.forward), userId: null }]) {
    if (r.phone && !seen.has(r.phone)) { seen.add(r.phone); out.push({ phone: r.phone, userId: r.userId }); }
  }
  return out;
}

export async function callerName(personId: string | null) {
  if (!personId) return null;
  const { data } = await supabaseAdmin().from("people").select("first_name, last_name, preferred_name").eq("id", personId).maybeSingle();
  if (!data || data.first_name === "New caller") return null;
  return `${data.preferred_name || data.first_name} ${data.last_name ?? ""}`.trim();
}
export const whoSpoken = async (c: CallRow) => (await callerName(c.person_id)) ?? `a caller at ${spoken(c.direction === "in" ? c.from_number : c.to_number)}`;

// ---------- finishing a call ----------
/** Runs once per call when it ends (Twilio's last status). Logs it on the person, texts back missed callers, alerts staff.
 *  Later news (the voicemail recording, its transcript) updates the same log line. */
export async function finishCall(id: string) {
  const admin = supabaseAdmin();
  const { data: claimed } = await admin.from("calls").update({ finished_at: new Date().toISOString() }).eq("id", id).is("finished_at", null).select("*").maybeSingle();
  if (!claimed) return refreshCallLog(id);
  const c = claimed as CallRow;
  const v = await gymVoice(c.gym_id);
  let outcome: CallRow["outcome"];
  if (c.direction === "in") outcome = c.answered_at ? "answered" : c.is_voicemail || (c.recording_sec ?? 0) > 0 ? "voicemail" : "missed";
  else outcome = c.answered_at ? "answered" : c.status === "failed" ? "failed" : "no_answer";
  // a new number becomes a lead when it left a voicemail, talked for 30 s or more, or gets the missed-call text
  let personId = c.person_id;
  const wantsText = c.direction === "in" && outcome !== "answered" && v.rules.textBack && !!e164(c.from_number);
  if (!personId && c.direction === "in" && (outcome === "voicemail" || (outcome === "answered" && (c.duration_sec ?? 0) >= 30) || wantsText)) {
    const { data } = await admin.rpc("find_caller", { p_gym: c.gym_id, p_phone: c.from_number, p_create: true });
    personId = (data as string | null) ?? null;
  }
  const done: CallRow = { ...c, outcome, person_id: personId };
  let activityId: string | null = null;
  // a click-to-call that never reached the member (the staff phone didn't answer, or no one pressed 1) isn't in their history
  const reachedThem = c.direction === "in" || !!c.answered_at || c.status === "they_missed";
  if (personId && reachedThem) {
    const { data: act } = await admin.from("activities").insert({
      gym_id: c.gym_id, person_id: personId, kind: "call", direction: c.direction, status: c.direction === "in" ? "received" : "sent",
      body: callSummary(done), created_by: c.direction === "out" ? c.staff_user_id : null,
      meta: { voice: true, call_id: c.id, outcome, sec: c.duration_sec ?? 0, rec: c.recording_sec ?? 0 },
    }).select("id").single();
    activityId = act?.id ?? null;
  }
  await admin.from("calls").update({ outcome, person_id: personId, activity_id: activityId, status: c.status === "talking" ? "ended" : c.status }).eq("id", id);
  if (!personId || c.direction !== "in" || outcome === "answered") return;

  // missed or voicemail: a text back (not twice in 12 hours), and a heads-up for the desk
  if (wantsText) {
    const since = new Date(Date.now() - 12 * 3600_000).toISOString();
    const { count } = await admin.from("calls").select("id", { count: "exact", head: true }).eq("person_id", personId).gte("texted_back_at", since);
    if (!count) {
      const { data: t } = await admin.from("activities").insert({
        gym_id: c.gym_id, person_id: personId, kind: "text", direction: "out", status: "queued", send_at: new Date().toISOString(),
        body: v.rules.textBackBody, meta: { auto: true, missed_call: c.id },
      }).select("id").single();
      await admin.from("calls").update({ texted_back_at: new Date().toISOString() }).eq("id", id);
      if (t?.id) await deliverQueued({ ids: [t.id] });
    }
  }
  const { data: convo } = await admin.from("conversations").select("assigned_to").eq("person_id", personId).maybeSingle();
  let to = (convo?.assigned_to as string | null) ?? null;
  if (!to) to = (await admin.from("gym_users").select("user_id").eq("gym_id", c.gym_id).eq("role", "owner").order("created_at").limit(1).maybeSingle()).data?.user_id ?? null;
  const name = (await callerName(personId)) ?? "a new caller";
  if (to) await sendPush(to, { title: outcome === "voicemail" ? `Voicemail from ${name}` : `Missed call from ${name}`, body: callSummary(done).slice(0, 140), url: `/admin/messages?c=${personId}` });
}

/** Rewrites a finished call's log line (a voicemail or transcript that arrived after the call ended). */
export async function refreshCallLog(id: string) {
  const admin = supabaseAdmin();
  const { data } = await admin.from("calls").select("*").eq("id", id).maybeSingle();
  const c = data as CallRow | null;
  if (!c?.finished_at) return;
  const outcome = c.direction === "in" && c.outcome === "missed" && (c.is_voicemail || (c.recording_sec ?? 0) > 0) ? "voicemail" : c.outcome;
  if (outcome !== c.outcome) await admin.from("calls").update({ outcome }).eq("id", id);
  if (!c.activity_id) return;
  const body = callSummary({ ...c, outcome });
  await admin.from("activities").update({ body, meta: { voice: true, call_id: c.id, outcome, sec: c.duration_sec ?? 0, rec: c.recording_sec ?? 0 } }).eq("id", c.activity_id);
  if (c.person_id) await admin.from("conversations").update({ last_preview: body.slice(0, 160) }).eq("person_id", c.person_id).eq("last_channel", "call");
}

/** The greeting, then a beep and up to 3 minutes for a message (written out by Twilio). */
export function voicemailTwiml(callId: string, v: GymVoice) {
  return `${say(fill(v.rules.greeting, v.gymName))}<Record maxLength="180" timeout="5" playBeep="true" finishOnKey="#" action="${hook("voicemail", { c: callId }, true)}" `
    + `recordingStatusCallback="${hook("recording", { c: callId, kind: "vm" }, true)}" recordingStatusCallbackMethod="POST" transcribe="true" transcribeCallback="${hook("transcript", { c: callId }, true)}"/><Hangup/>`;
}

/** Twilio's record attributes for a <Dial>, when the gym records calls. */
export function recordAttrs(callId: string, v: GymVoice) {
  return v.rules.record ? ` record="record-from-answer-dual" recordingStatusCallback="${hook("recording", { c: callId, kind: "call" }, true)}" recordingStatusCallbackMethod="POST"` : "";
}

export const FINAL = ["completed", "busy", "no-answer", "failed", "canceled"];
