"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { afterNewLead } from "@/lib/crm";
import { landingData } from "./data";

export type LandingState = { error?: string; field?: string } | null;

/** Public campaign page form. Creates (or finds) the lead, tags them, and signs them up for the event if the page has one. */
export async function submitLanding(gymSlug: string, pageSlug: string, _: LandingState, fd: FormData): Promise<LandingState> {
  if (String(fd.get("website") || "")) return { error: "Something went wrong. Try again." };   // bots fill the hidden field
  const d = await landingData(gymSlug, pageSlug);
  if (!d) return { error: "This page isn't taking sign-ups right now." };
  const s = (k: string) => String(fd.get(k) || "").trim();
  if (!s("first_name")) return { error: "Please add your first name.", field: "first_name" };
  const digits = s("phone").replace(/\D/g, "");
  if (!s("email") && digits.length < 10) return { error: "Add a phone number or email so we can reach you.", field: "phone" };
  if (s("email") && !/^\S+@\S+\.\S+$/.test(s("email"))) return { error: "That email doesn't look right.", field: "email" };
  if (s("phone") && digits.length < 10) return { error: "Please add a 10-digit phone number.", field: "phone" };
  let utm: Record<string, string> = {};
  try { utm = JSON.parse(s("utm") || "{}"); } catch { /* ignore */ }
  const payload = {
    first_name: s("first_name"), last_name: s("last_name"), email: s("email"), phone: s("phone"), goal: s("goal"),
    source: s("source"), utm, ref: s("ref"),
    sms_opt_in: fd.get("sms_opt_in") === "on", email_opt_in: fd.get("email_opt_in") === "on",
  };
  const { data, error } = await supabaseAdmin().rpc("submit_landing", { p_page: d.page.id, p_data: payload });
  if (error) return { error: "Something went wrong saving your details. Try again." };
  const r = data as { ok?: boolean; blocked?: boolean; message?: string; lead_id?: string; person_id?: string; existing_member?: boolean; waiver_token?: string | null; waiver_needed?: boolean };
  if (!r.ok) return { error: r.message ?? "Please check your details." };
  after(() => afterNewLead(r, d.gym.id));
  const q = new URLSearchParams({ n: payload.first_name });
  if (r.waiver_token && r.waiver_needed) q.set("w", r.waiver_token);
  if (r.existing_member) q.set("m", "1");
  redirect(`/p/${gymSlug}/${pageSlug}/done?${q}`);
}
