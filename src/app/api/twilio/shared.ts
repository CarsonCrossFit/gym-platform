import { twilioValid } from "@/lib/comms-text";
import { siteUrl } from "@/lib/site";
import { webhookAccount } from "@/lib/sms";

/** Reads Twilio's form post, finds which gym's Twilio account sent it, and checks its signature with that
 *  account's auth token. Unknown accounts are refused. (Locally, with no Twilio set up, the check is skipped.) */
export async function twilioForm(req: Request): Promise<{ params: Record<string, string>; ok: boolean; gymId: string | null }> {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => { params[k] = String(v); });
  const acct = await webhookAccount(params.AccountSid, params.To);
  if (!acct) {
    const anyTwilio = !!process.env.TWILIO_AUTH_TOKEN;
    return { params, ok: !anyTwilio && process.env.NODE_ENV !== "production" && !params.AccountSid, gymId: null };
  }
  const sig = req.headers.get("x-twilio-signature");
  const u = new URL(req.url);
  const candidates = [req.url, `${siteUrl()}${u.pathname}${u.search}`];
  const host = req.headers.get("x-forwarded-host");
  if (host) candidates.push(`https://${host}${u.pathname}${u.search}`);
  return { params, ok: candidates.some((url) => twilioValid(acct.token, sig, url, params)), gymId: acct.gymId };
}

export const EMPTY_TWIML = `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
