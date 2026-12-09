"use server";
import { redirect } from "next/navigation";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { getContext } from "@/lib/context";
import { createMembershipCheckout } from "@/lib/billing";
import { friendlyStripeError } from "@/lib/stripe";
import { normPhone } from "@/lib/utils";
import { joinData } from "../../data";

/** Step 1: create the member's login and profile (or reuse a lead's profile with the same email). */
export async function joinStart(slug: string, planId: string, _: unknown, fd: FormData) {
  const d = await joinData(slug);
  const plan = d?.plans.find((p) => p.id === planId);
  if (!d || !plan) return { error: "That plan isn't available any more." };
  const first = String(fd.get("first_name") || "").trim();
  const last = String(fd.get("last_name") || "").trim();
  const email = String(fd.get("email") || "").trim().toLowerCase();
  const phone = normPhone(String(fd.get("phone") || ""));
  const birthday = String(fd.get("birthday") || "") || null;
  const password = String(fd.get("password") || "");
  if (!first || !last || !email) return { error: "Please fill in your name and email." };
  if (password.length < 8) return { error: "Use a password with at least 8 characters." };
  if (birthday && (Date.now() - new Date(birthday).getTime()) / (365.25 * 86400000) < 18) {
    return { error: "Under 18? A parent or guardian needs to sign up with the front desk so they can sign the waiver." };
  }
  const admin = supabaseAdmin();
  const gymId = d.gym.id;

  const { data: created, error: uErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { first_name: first, last_name: last } });
  if (uErr || !created.user) {
    if (/already|registered|exists/i.test(uErr?.message ?? "")) return { error: "You already have an account with that email.", signIn: true };
    return { error: uErr?.message ?? "We couldn't create your account. Try again." };
  }
  const userId = created.user.id;

  // Reuse an existing profile (e.g. a lead or an imported Kilo member) with the same email.
  const { data: existing } = await admin.from("people").select("id, user_id").eq("gym_id", gymId).ilike("email", email).is("archived_at", null).limit(1).maybeSingle();
  let personId = existing && !existing.user_id ? existing.id : null;
  const fields = {
    first_name: first, last_name: last, email, phone, birthday, user_id: userId,
    email_opt_in: fd.get("email_opt_in") === "on", sms_opt_in: fd.get("sms_opt_in") === "on",
    ...(fd.get("sms_opt_in") === "on" ? { sms_opt_in_at: new Date().toISOString(), sms_opt_in_source: "online join" } : {}),
    ...(fd.get("email_opt_in") === "on" ? { email_opt_in_at: new Date().toISOString(), email_opt_in_source: "online join" } : {}),
  };
  if (personId) {
    const { error } = await admin.from("people").update(fields).eq("id", personId);
    if (error) return cleanup(userId, error.message);
  } else {
    const { data: p, error } = await admin.from("people").insert({ gym_id: gymId, status: "lead", source: "Online join", ...fields }).select("id").single();
    if (error || !p) return cleanup(userId, error?.message);
    personId = p.id;
  }
  const { error: guErr } = await admin.from("gym_users").insert({ gym_id: gymId, user_id: userId, role: "member", person_id: personId, email });
  if (guErr) return cleanup(userId, guErr.message);

  const supabase = await supabaseServer();
  await supabase.auth.signInWithPassword({ email, password });
  redirect(`/sign/${personId}?back=${encodeURIComponent(`/join/${slug}/${planId}/pay`)}`);
}

async function cleanup(userId: string, msg?: string) {
  await supabaseAdmin().auth.admin.deleteUser(userId);
  return { error: msg?.includes("sms_opt_in") ? "Something went wrong saving your details. Try again." : msg ?? "Something went wrong. Try again." };
}

/** Step 3: hand off to Stripe's secure checkout. */
export async function goToPayment(slug: string, planId: string) {
  const ctx = await getContext();
  if (!ctx?.personId) redirect(`/login?next=${encodeURIComponent(`/join/${slug}/${planId}/pay`)}`);
  const d = await joinData(slug);
  if (!d || d.gym.id !== ctx.gymId || !d.plans.some((p) => p.id === planId)) return { error: "That plan isn't available any more." };
  let url: string;
  try {
    ({ url } = await createMembershipCheckout({
      personId: ctx.personId, planId, source: "online",
      successPath: `/join/${slug}/${planId}/done`, cancelPath: `/join/${slug}/${planId}/pay`,
    }));
  } catch (e) {
    return { error: friendlyStripeError(e) };
  }
  redirect(url);
}
