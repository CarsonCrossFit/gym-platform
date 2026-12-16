import "server-only";
import { siteUrl } from "./site";
import { supabaseAdmin } from "./supabase/server";
import { seal, unseal } from "./secrets";

// Texting. The gym the platform runs on uses the platform's Twilio keys (Vercel env). Every other gym texts
// from ITS OWN Twilio account (its own number and A2P registration), saved encrypted in gym_secrets, so a
// gym's members never get texts from another gym's number and their replies always come back to the right gym.

export type TwilioCreds = { sid: string; token: string; from?: string | null; service?: string | null };

/** Local tests only: TWILIO_API_BASE points every Twilio host at tests/fake-twilio.mjs. */
export const twilioApi = (host: "api" | "messaging") =>
  (process.env.NODE_ENV !== "production" && process.env.TWILIO_API_BASE) || `https://${host}.twilio.com`;

function envCreds(): TwilioCreds | null {
  const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID || null, from = process.env.TWILIO_FROM || null;
  return sid && token && (service || from) ? { sid, token, service, from } : null;
}

/** Does the platform's own Twilio (env) belong to this gym? Only the gym the platform runs on. */
async function platformGym(gymId: string) {
  const { data } = await supabaseAdmin().from("gym_accounts").select("uses_platform_stripe").eq("gym_id", gymId).maybeSingle();
  return !data || !!data.uses_platform_stripe;   // installs from before Phase 9 have one gym and no account rows
}

const cache = new Map<string, { at: number; creds: TwilioCreds | null; own: boolean }>();
/** Which Twilio account a gym texts from (null = texting isn't connected for this gym). */
export async function gymTwilio(gymId: string): Promise<{ creds: TwilioCreds | null; own: boolean }> {
  const hit = cache.get(gymId);
  if (hit && Date.now() - hit.at < 30_000) return hit;
  let out: { creds: TwilioCreds | null; own: boolean };
  if (await platformGym(gymId)) out = { creds: envCreds(), own: false };
  else {
    const { data } = await supabaseAdmin().from("gym_secrets").select("data_enc").eq("gym_id", gymId).eq("kind", "twilio").maybeSingle();
    out = { creds: data ? unseal<TwilioCreds>(data.data_enc) : null, own: true };
  }
  cache.set(gymId, { at: Date.now(), ...out });
  return out;
}

export async function twilioReady(gymId: string) {
  return !!(await gymTwilio(gymId)).creds;
}

/** +1XXXXXXXXXX from any US-style number, or null. */
export function e164(to: string | null | undefined) {
  const digits = (to ?? "").replace(/\D/g, "");
  return digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : null;
}

export const twilioAuth = (c: TwilioCreds) => `Basic ${Buffer.from(`${c.sid}:${c.token}`).toString("base64")}`;

/** Sends one text from the gym's Twilio account. Delivery updates come back to /api/twilio/status. */
export async function twilioSend(gymId: string, to: string, body: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const { creds } = await gymTwilio(gymId);
  if (!creds) return { ok: false, error: "texting isn't connected yet" };
  const num = e164(to);
  if (!num) return { ok: false, error: "phone number isn't valid" };
  const params = new URLSearchParams({ To: num, Body: body });
  if (creds.service) params.set("MessagingServiceSid", creds.service);
  else params.set("From", creds.from!);
  if (siteUrl().startsWith("https://")) params.set("StatusCallback", `${siteUrl()}/api/twilio/status`);
  try {
    const r = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${creds.sid}/Messages.json`, {
      method: "POST", headers: { Authorization: twilioAuth(creds), "Content-Type": "application/x-www-form-urlencoded" }, body: params,
    });
    const j = (await r.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!r.ok) return { ok: false, error: j.message ? `Twilio: ${j.message}` : `Twilio error ${r.status}` };
    return { ok: true, id: j.sid };
  } catch (e) {
    return { ok: false, error: `Twilio unreachable: ${(e as Error).message}` };
  }
}

/** Older helper (staff alerts, notifications): sends a text when the gym has texting and the person agreed to texts. */
export async function sendSms(gymId: string, to: string | null | undefined, body: string, optedIn: boolean) {
  if (!to || !optedIn) return false;
  return (await twilioSend(gymId, to, body)).ok;
}

/** A webhook from Twilio: which gym's account sent it, and the auth token to check its signature with. */
export async function webhookAccount(accountSid: string | undefined, to: string | undefined): Promise<{ gymId: string | null; token: string } | null> {
  const env = envCreds();
  const admin = supabaseAdmin();
  if (env && accountSid === env.sid) {
    const { data } = await admin.from("gym_accounts").select("gym_id").eq("uses_platform_stripe", true);
    return { gymId: data?.length === 1 ? data[0].gym_id : null, token: env.token };
  }
  if (!accountSid) return null;
  const { data: rows } = await admin.from("gym_secrets").select("gym_id, data_enc").eq("kind", "twilio").eq("account_ref", accountSid);
  if (!rows?.length) return null;
  let row = rows[0];
  if (rows.length > 1) {
    // one Twilio account shared by several gyms (one owner, more than one location): pick by the number texted
    const want = (to ?? "").replace(/\D/g, "").slice(-10);
    const { data: st } = await admin.from("gym_settings").select("gym_id, contact").in("gym_id", rows.map((r) => r.gym_id));
    const g = (st ?? []).find((s) => String((s.contact as { sms_number?: string } | null)?.sms_number ?? "").replace(/\D/g, "").slice(-10) === want);
    if (!g) return null;
    row = rows.find((r) => r.gym_id === g.gym_id)!;
  }
  const c = unseal<TwilioCreds>(row.data_enc);
  return c ? { gymId: row.gym_id, token: c.token } : null;
}

/** Check a gym's own Twilio details, point its inbound texts at this app, and save them (encrypted). */
export async function connectTwilio(gymId: string, input: { sid: string; token: string; sender: string }) {
  const sid = input.sid.trim(), token = input.token.trim(), sender = input.sender.trim();
  if (!/^AC[0-9a-fA-F]{32}$/.test(sid)) return { error: "The Account SID starts with AC and is 34 characters." };
  if (token.length < 20) return { error: "The Auth Token looks too short." };
  const service = /^MG[0-9a-fA-F]{32}$/.test(sender) ? sender : null;
  const from = service ? null : e164(sender);
  if (!service && !from) return { error: "Enter your Twilio number (like 310-555-0100) or a Messaging Service SID (starts with MG)." };
  const creds: TwilioCreds = { sid, token, service, from };
  const head = { Authorization: twilioAuth(creds) };
  const acct = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${sid}.json`, { headers: head }).catch(() => null);
  if (!acct || acct.status === 401 || acct.status === 404) return { error: "Twilio didn't accept that Account SID and Auth Token." };
  if (!acct.ok) return { error: `Twilio answered ${acct.status}. Try again in a minute.` };
  // Inbound texts and delivery receipts: set them on the service or the number, so nothing has to be pasted.
  let hooked = false, number: string | null = from;
  const hooks = { inbound: `${siteUrl()}/api/twilio/inbound`, status: `${siteUrl()}/api/twilio/status` };
  if (service) {
    const r = await fetch(`${twilioApi("messaging")}/v1/Services/${service}`, {
      method: "POST", headers: { ...head, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ InboundRequestUrl: hooks.inbound, InboundMethod: "POST", StatusCallback: hooks.status, UseInboundWebhookOnNumber: "false" }),
    }).catch(() => null);
    if (r?.status === 404) return { error: "That Messaging Service isn't in this Twilio account." };
    hooked = !!r?.ok;
    const nums = await fetch(`${twilioApi("messaging")}/v1/Services/${service}/PhoneNumbers?PageSize=1`, { headers: head }).then((x) => x.ok ? x.json() : null).catch(() => null) as { phone_numbers?: { phone_number: string }[] } | null;
    number = nums?.phone_numbers?.[0]?.phone_number ?? null;
  } else {
    const list = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(from!)}`, { headers: head })
      .then((x) => x.ok ? x.json() : null).catch(() => null) as { incoming_phone_numbers?: { sid: string }[] } | null;
    const pn = list?.incoming_phone_numbers?.[0];
    if (!pn) return { error: "That number isn't in this Twilio account." };
    const r = await fetch(`${twilioApi("api")}/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers/${pn.sid}.json`, {
      method: "POST", headers: { ...head, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ SmsUrl: hooks.inbound, SmsMethod: "POST", StatusCallback: hooks.status }),
    }).catch(() => null);
    hooked = !!r?.ok;
  }
  const admin = supabaseAdmin();
  const label = number ? `(${number.slice(-10, -7)}) ${number.slice(-7, -4)}-${number.slice(-4)}` : service;
  const { error } = await admin.from("gym_secrets").upsert({ gym_id: gymId, kind: "twilio", account_ref: sid, label, data_enc: seal(creds), updated_at: new Date().toISOString() });
  if (error) return { error: error.message };
  if (number) {
    const { data: st } = await admin.from("gym_settings").select("contact").eq("gym_id", gymId).single();
    await admin.from("gym_settings").update({ contact: { ...(st?.contact ?? {}), sms_number: number } }).eq("gym_id", gymId);
  }
  cache.delete(gymId);
  return { ok: hooked ? `Texting connected${number ? ` from ${label}` : ""}. Replies come straight into Messages.` : `Saved. Twilio didn't let us set the reply address, so set "A message comes in" to ${hooks.inbound} in Twilio.`, hooked };
}

export async function disconnectTwilio(gymId: string) {
  await supabaseAdmin().from("gym_secrets").delete().eq("gym_id", gymId).eq("kind", "twilio");
  cache.delete(gymId);
}
