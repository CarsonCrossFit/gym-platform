"use server";
import { headers } from "next/headers";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { saveWaiverPdf } from "@/lib/waiver-pdf";

export async function signWaiver(input: { personId: string; templateId: string; signerName: string; relation: "self" | "guardian"; png: string }) {
  const ctx = await requireContext();
  if (!input.signerName.trim()) return { error: "Type your full name." };
  if (!input.png.startsWith("data:image/png;base64,") || input.png.length < 1500) return { error: "Please sign in the box." };
  if (input.png.length > 600_000) return { error: "Signature is too large. Clear and try again." };
  const supabase = await supabaseServer();
  const { data: t } = await supabase.from("waiver_templates").select("id, version, gym_id, is_current").eq("id", input.templateId).single();
  if (!t?.is_current) return { error: "The waiver changed while you were signing. Reload the page." };
  const { data: p } = await supabase.from("people").select("birthday").eq("id", input.personId).single();
  const minor = p?.birthday && (Date.now() - new Date(p.birthday).getTime()) / (365.25 * 86400000) < 18;
  if (minor && input.relation !== "guardian") return { error: "A parent or guardian has to sign for someone under 18." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const { data, error } = await supabase.from("waiver_signatures").insert({
    gym_id: t.gym_id, template_id: t.id, template_version: t.version, person_id: input.personId,
    signed_by_person_id: ctx.role === "member" ? ctx.personId : input.relation === "self" ? input.personId : null,
    signer_name: input.signerName.trim(), signer_relation: input.relation, signature_png: input.png, ip, user_agent: h.get("user-agent")?.slice(0, 300) ?? null,
  }).select("id, signed_at").single();
  if (error) return { error: error.message };
  const { data: full } = await supabase.from("waiver_templates").select("title, body, version").eq("id", t.id).single();
  const { data: who } = await supabase.from("people").select("first_name, last_name, birthday").eq("id", input.personId).single();
  if (full && who) {
    await saveWaiverPdf({
      gymId: t.gym_id, personId: input.personId, gymName: ctx.gymName,
      tz: ctx.settings.contact.timezone || "America/Los_Angeles", t: full, p: who,
      s: { id: data.id, signed_at: data.signed_at, signer_name: input.signerName.trim(), signer_relation: input.relation, ip, user_agent: h.get("user-agent")?.slice(0, 300) ?? null, signature_png: input.png },
    });
  }
  return { ok: true, id: data.id };
}
