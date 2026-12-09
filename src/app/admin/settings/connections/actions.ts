"use server";
import { requireContext, ADMIN } from "@/lib/context";
import { sendEmail } from "@/lib/email";

export async function sendTestEmail() {
  const ctx = await requireContext(ADMIN);
  if (!ctx.email) return { error: "Your login has no email address." };
  const ok = await sendEmail(ctx.email, `Test email from ${ctx.gymName}`, `<p>It works. Emails from ${ctx.gymName} will arrive like this one.</p>`);
  return ok ? { ok: `Sent to ${ctx.email}. Check your inbox (and spam, the first time).` } : { error: "Email isn't connected yet, or Resend refused it. Check the steps above." };
}

export async function sendTestText() {
  const ctx = await requireContext(ADMIN);
  const { supabaseServer } = await import("@/lib/supabase/server");
  const { twilioSend } = await import("@/lib/sms");
  if (!ctx.personId) return { error: "Your login isn't linked to a profile with a phone number." };
  const supabase = await supabaseServer();
  const { data: me } = await supabase.from("people").select("phone").eq("id", ctx.personId).single();
  if (!me?.phone) return { error: "Add your mobile number to your own profile first." };
  const r = await twilioSend(me.phone, `Test text from ${ctx.gymName}. Texting works!`);
  return r.ok ? { ok: `Sent to ${me.phone}.` } : { error: r.error ?? "Twilio refused it. Check the steps above." };
}
