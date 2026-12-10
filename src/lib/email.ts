import "server-only";

/** Resend's API. Local tests can point it at tests/fake-resend.mjs; production always uses the real one. */
export function resendBase() {
  return (process.env.NODE_ENV !== "production" && process.env.RESEND_API_URL) || "https://api.resend.com";
}

export function emailConfigured() {
  return !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

/** Sends one email through Resend. Opens / clicks / bounces come back to /api/resend/webhook. */
export async function resendSend(o: { to: string; subject: string; html: string; text?: string; replyTo?: string | null; headers?: Record<string, string>; fromName?: string | null }): Promise<{ ok: boolean; id?: string; error?: string }> {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) return { ok: false, error: "email isn't connected yet" };
  // "Gym Name <hello@domain>" when EMAIL_FROM is just an address
  const sender = o.fromName && !from.includes("<") ? `${o.fromName.replace(/[<>"]/g, "")} <${from}>` : from;
  try {
    const r = await fetch(`${resendBase()}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: sender, to: o.to, subject: o.subject, html: o.html, text: o.text, reply_to: o.replyTo || undefined, headers: o.headers }),
    });
    const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!r.ok) return { ok: false, error: j.message ? `Resend: ${j.message}` : `Resend error ${r.status}` };
    return { ok: true, id: j.id };
  } catch (e) {
    return { ok: false, error: `Resend unreachable: ${(e as Error).message}` };
  }
}

/** Sends an email through Resend when RESEND_API_KEY is set. Returns false if email isn't configured yet. */
export async function sendEmail(to: string, subject: string, html: string) {
  return (await resendSend({ to, subject, html })).ok;
}
