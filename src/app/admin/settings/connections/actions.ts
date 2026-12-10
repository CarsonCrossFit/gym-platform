"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { sendEmail } from "@/lib/email";
import { friendlyStripeError } from "@/lib/stripe";
import { onboardingLink, oauthLink, refreshConnect, disconnect } from "@/lib/stripe-connect";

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

// ---------- the gym's own Stripe account (Stripe Connect) ----------
type R = { ok?: string; error?: string; url?: string } | null;

const owner = () => requireContext(["owner"]);
const fail = (e: unknown): R => ({ error: friendlyStripeError(e) });

export async function startStripeSignup(): Promise<R> {
  const ctx = await owner();
  try { return { url: await onboardingLink(ctx.gymId, { gymName: ctx.gymName, email: ctx.email }) }; } catch (e) { return fail(e); }
}

export async function startStripeConnect(): Promise<R> {
  const ctx = await owner();
  try { return { url: await oauthLink(ctx.gymId, ctx.userId) }; } catch (e) { return fail(e); }
}

export async function checkStripe(): Promise<R> {
  const ctx = await owner();
  try {
    const g = await refreshConnect(ctx.gymId);
    return { ok: g.ready ? "Your Stripe account can take card payments." : "Stripe still needs a few details before you can take cards." };
  } catch (e) { return fail(e); }
}

export async function disconnectStripe(): Promise<R> {
  const ctx = await owner();
  try { await disconnect(ctx.gymId, ctx.userId); revalidatePath("/admin", "layout"); return { ok: "Stripe disconnected." }; } catch (e) { return fail(e); }
}
