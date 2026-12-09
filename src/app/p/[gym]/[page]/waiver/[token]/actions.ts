"use server";
import { headers } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/server";
import { saveWaiverPdf } from "@/lib/waiver-pdf";

/** Guest waiver from an event sign-up link. No login: the link's token is the proof. Service role, scoped to that one guest. */
export async function signGuestWaiver(token: string, input: { personId: string; templateId: string; signerName: string; relation: "self" | "guardian"; png: string }) {
  if (!/^[0-9a-f]{32}$/i.test(token)) return { error: "This link isn't valid." };
  if (!input.signerName.trim()) return { error: "Type your full name." };
  if (!input.png.startsWith("data:image/png;base64,") || input.png.length < 1500) return { error: "Please sign in the box." };
  if (input.png.length > 600_000) return { error: "Signature is too large. Clear and try again." };
  const admin = supabaseAdmin();
  const { data: g } = await admin.rpc("guest_for_token", { p_token: token });
  const guest = g as { gym_id: string; person_id: string; birthday: string | null; signed: boolean } | null;
  if (!guest || guest.person_id !== input.personId) return { error: "This link isn't valid." };
  const { data: t } = await admin.from("waiver_templates").select("id, version, gym_id, is_current, title, body").eq("id", input.templateId).single();
  if (!t?.is_current || t.gym_id !== guest.gym_id) return { error: "The waiver changed while you were signing. Reload the page." };
  const minor = guest.birthday && (Date.now() - new Date(guest.birthday).getTime()) / (365.25 * 86400000) < 18;
  if (minor && input.relation !== "guardian") return { error: "A parent or guardian has to sign for someone under 18." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const ua = h.get("user-agent")?.slice(0, 300) ?? null;
  const { data, error } = await admin.from("waiver_signatures").insert({
    gym_id: t.gym_id, template_id: t.id, template_version: t.version, person_id: guest.person_id,
    signed_by_person_id: input.relation === "self" ? guest.person_id : null,
    signer_name: input.signerName.trim(), signer_relation: input.relation, signature_png: input.png, ip, user_agent: ua,
  }).select("id, signed_at").single();
  if (error) return { error: "Couldn't save your signature. Try again." };
  const [{ data: who }, { data: gym }, { data: s }] = await Promise.all([
    admin.from("people").select("first_name, last_name, birthday").eq("id", guest.person_id).single(),
    admin.from("gyms").select("name").eq("id", t.gym_id).single(),
    admin.from("gym_settings").select("brand, contact").eq("gym_id", t.gym_id).single(),
  ]);
  if (who) {
    await saveWaiverPdf({
      gymId: t.gym_id, personId: guest.person_id, gymName: (s?.brand as { name?: string })?.name || gym?.name || "",
      tz: (s?.contact as { timezone?: string })?.timezone || "America/Los_Angeles", t: { title: t.title, body: t.body, version: t.version }, p: who,
      s: { id: data.id, signed_at: data.signed_at, signer_name: input.signerName.trim(), signer_relation: input.relation, ip, user_agent: ua, signature_png: input.png },
    });
  }
  return { ok: true, id: data.id };
}
