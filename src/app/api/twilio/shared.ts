import { twilioValid } from "@/lib/comms-text";
import { siteUrl } from "@/lib/site";

/** Reads Twilio's form post and checks its signature (skipped only when no auth token is set, e.g. local dev). */
export async function twilioForm(req: Request) {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => { params[k] = String(v); });
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return { params, ok: process.env.NODE_ENV !== "production" };
  const sig = req.headers.get("x-twilio-signature");
  const u = new URL(req.url);
  const candidates = [req.url, `${siteUrl()}${u.pathname}${u.search}`];
  const host = req.headers.get("x-forwarded-host");
  if (host) candidates.push(`https://${host}${u.pathname}${u.search}`);
  return { params, ok: candidates.some((url) => twilioValid(token, sig, url, params)) };
}

export const EMPTY_TWIML = `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
