import "server-only";
import { siteUrl } from "./site";

export function twilioConfigured() {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID));
}

/** +1XXXXXXXXXX from any US-style number, or null. */
export function e164(to: string | null | undefined) {
  const digits = (to ?? "").replace(/\D/g, "");
  return digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : null;
}

/** Sends one text through Twilio. Delivery updates come back to /api/twilio/status. */
export async function twilioSend(to: string, body: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
  if (!twilioConfigured()) return { ok: false, error: "texting isn't connected yet" };
  const num = e164(to);
  if (!num) return { ok: false, error: "phone number isn't valid" };
  const params = new URLSearchParams({ To: num, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) params.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
  else params.set("From", process.env.TWILIO_FROM!);
  if (siteUrl().startsWith("https://")) params.set("StatusCallback", `${siteUrl()}/api/twilio/status`);
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });
    const j = (await r.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!r.ok) return { ok: false, error: j.message ? `Twilio: ${j.message}` : `Twilio error ${r.status}` };
    return { ok: true, id: j.sid };
  } catch (e) {
    return { ok: false, error: `Twilio unreachable: ${(e as Error).message}` };
  }
}

/** Older helper (staff alerts, notifications): sends a text when Twilio is set up and the person agreed to texts. */
export async function sendSms(to: string | null | undefined, body: string, optedIn: boolean) {
  if (!to || !optedIn) return false;
  return (await twilioSend(to, body)).ok;
}
