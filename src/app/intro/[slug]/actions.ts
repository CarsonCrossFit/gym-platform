"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { afterNewLead } from "@/lib/crm";
import { introData } from "./data";

export type IntroState = { error?: string; field?: string; slotTaken?: boolean } | null;

/** Public "Book an intro" form. Creates (or finds) the lead, books the picked time, and sends the welcome / confirmation. */
export async function submitIntro(slug: string, _: IntroState, fd: FormData): Promise<IntroState> {
  if (String(fd.get("website") || "")) return { error: "Something went wrong. Try again." };   // bots fill the hidden field
  const d = await introData(slug);
  if (!d) return { error: "This page isn't available." };
  const s = (k: string) => String(fd.get(k) || "").trim();
  if (!s("first_name")) return { error: "Please add your first name.", field: "first_name" };
  const digits = s("phone").replace(/\D/g, "");
  if (!s("email") && digits.length < 10) return { error: "Add a phone number or email so we can reach you.", field: "phone" };
  if (s("email") && !/^\S+@\S+\.\S+$/.test(s("email"))) return { error: "That email doesn't look right.", field: "email" };
  if (s("phone") && digits.length < 10) return { error: "Please add a 10-digit phone number.", field: "phone" };
  let utm: Record<string, string> = {};
  try { utm = JSON.parse(s("utm") || "{}"); } catch { /* ignore */ }
  const at = s("intro_at"), resource = s("intro_resource");
  const payload = {
    first_name: s("first_name"), last_name: s("last_name"), email: s("email"), phone: s("phone"),
    interest: s("interest"), goal: s("goal"), best_time: s("best_time"),
    source: s("source") || "Website form", utm, ref: s("ref"),
    sms_opt_in: fd.get("sms_opt_in") === "on", email_opt_in: fd.get("email_opt_in") === "on",
    consent_source: "Book an intro form", intro_resource_id: at && resource ? resource : null, intro_at: at || null,
  };
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("submit_lead", { p_gym: d.gym.id, p_data: payload });
  if (error) return { error: "Something went wrong saving your details. Try again." };
  const r = data as { ok: boolean; message?: string; lead_id?: string; person_id?: string; existing_member?: boolean; appointment?: { ok: boolean; status?: string; appointment_id?: string; message?: string } };
  if (!r.ok) return { error: r.message ?? "Please check your details." };
  after(() => afterNewLead(r, d.gym.id));
  if (at && r.appointment && !r.appointment.ok) {
    // Saved as a lead; only the time didn't work. Let them pick again.
    return { error: `${r.appointment.message ?? "That time was just taken."} Your details are saved, so just pick another time.`, slotTaken: true };
  }
  const q = new URLSearchParams({ n: payload.first_name });
  if (r.appointment?.appointment_id) q.set("a", r.appointment.appointment_id);
  if (fd.get("embed") === "1") q.set("embed", "1");
  if (r.existing_member) q.set("m", "1");
  redirect(`/intro/${slug}/done?${q}`);
}
