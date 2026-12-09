"use server";
import { requireContext, ADMIN } from "@/lib/context";
import { sendEmail } from "@/lib/email";

export async function sendTestEmail() {
  const ctx = await requireContext(ADMIN);
  if (!ctx.email) return { error: "Your login has no email address." };
  const ok = await sendEmail(ctx.email, `Test email from ${ctx.gymName}`, `<p>It works. Emails from ${ctx.gymName} will arrive like this one.</p>`);
  return ok ? { ok: `Sent to ${ctx.email}. Check your inbox (and spam, the first time).` } : { error: "Email isn't connected yet, or Resend refused it. Check the steps above." };
}
