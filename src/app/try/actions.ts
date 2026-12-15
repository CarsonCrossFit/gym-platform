"use server";
import { revalidatePath } from "next/cache";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { leadKey } from "@/lib/lead-key";
import { siteUrl } from "@/lib/site";
import { TEST_SOURCE } from "./test-source";

type R = { error?: string; ok?: string; leadId?: string };

/**
 * The practice website's "Send us a message" form. It goes in the same way a form on a gym's own site
 * (WordPress, Wix, a Facebook lead ad) would through Zapier: a POST to the gym's lead webhook.
 */
export async function sendTestContact(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(DESK);
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  if (!s("first_name")) return { error: "Add a first name." };
  if (!s("email") && s("phone").replace(/\D/g, "").length < 10) return { error: "Add an email or a 10-digit phone number." };
  const key = await leadKey(ctx.gymId);
  let res: Response;
  try {
    res = await fetch(`${siteUrl()}/api/leads/${encodeURIComponent(ctx.gymSlug)}`, {
      method: "POST", headers: { "content-type": "application/json", "x-api-key": key }, cache: "no-store",
      body: JSON.stringify({
        first_name: s("first_name"), last_name: s("last_name"), email: s("email"), phone: s("phone"),
        interest: s("interest"), message: s("message"), source: `${TEST_SOURCE} (contact form)`,
        sms_opt_in: fd.get("sms_opt_in") === "on", email_opt_in: fd.get("sms_opt_in") === "on",
      }),
    });
  } catch {
    return { error: "Couldn't reach the lead webhook. Try again." };
  }
  const r = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string; lead_id?: string; existing_member?: boolean; duplicate?: boolean; created?: boolean };
  if (!res.ok || !r.ok) return { error: r.message ?? r.error ?? `The webhook answered ${res.status}.` };
  revalidatePath("/admin/leads", "layout"); revalidatePath("/admin/messages");
  const msg = s("message") ? " The message is in Messages." : "";
  if (r.existing_member) return { ok: `Sent. That email or phone belongs to a member, so it went on their profile, not into the pipeline.${msg} Use a new name and email to see a new lead.` };
  if (!r.created) return { ok: `Sent. That email or phone matches a lead you already have, so it was added to that lead instead of making a second one.${msg} Use a different email and phone to see a brand-new lead.`, leadId: r.lead_id };
  return { ok: `Sent. It's in your pipeline under New lead.${msg}`, leadId: r.lead_id };
}

/** Removes every lead that came from the practice website (only people who never became members). */
export async function clearTestLeads(): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: leads, error } = await supabase.from("leads").select("id, person_id, people!leads_person_id_fkey(status)")
    .eq("gym_id", ctx.gymId).like("source", `${TEST_SOURCE}%`);
  if (error) return { error: error.message };
  const test = (leads ?? []).filter((l) => {
    const p = l.people as unknown as { status?: string } | null;
    return !p || p.status === "lead" || p.status === "former";
  });
  if (!test.length) return { ok: "No test leads to remove." };
  const ids = test.map((l) => l.person_id);
  const { data: appts } = await supabase.from("appointments").select("id").in("person_id", ids).eq("status", "booked");
  for (const a of appts ?? []) await supabase.rpc("cancel_appointment", { p_appointment: a.id });
  const { error: dErr } = await supabase.from("leads").delete().in("id", test.map((l) => l.id));
  if (dErr) return { error: dErr.message };
  await supabase.from("people").update({ archived_at: new Date().toISOString() }).in("id", ids).eq("gym_id", ctx.gymId).in("status", ["lead", "former"]);
  revalidatePath("/admin/leads", "layout"); revalidatePath("/admin/tasks"); revalidatePath("/try");
  return { ok: `Removed ${test.length} test lead${test.length === 1 ? "" : "s"}${appts?.length ? ` and cancelled ${appts.length} test intro${appts.length === 1 ? "" : "s"}` : ""}.` };
}
