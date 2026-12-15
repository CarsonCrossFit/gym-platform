"use server";
import { revalidatePath } from "next/cache";
import { createHash } from "node:crypto";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { normPhone } from "@/lib/utils";

export async function saveMyProfile(personId: string, _: unknown, fd: FormData) {
  await requireContext();
  const supabase = await supabaseServer();
  const patch: Record<string, unknown> = {};
  for (const k of ["preferred_name", "address_line1", "city", "state", "postal_code", "emergency_name", "emergency_relation"]) patch[k] = String(fd.get(k) ?? "").trim();
  patch.phone = normPhone(String(fd.get("phone") ?? "")) ?? "";
  patch.emergency_phone = normPhone(String(fd.get("emergency_phone") ?? "")) ?? "";
  const em = fd.get("email_opt_in") === "on", sm = fd.get("sms_opt_in") === "on";
  const { data: cur } = await supabase.from("people").select("email_opt_in, sms_opt_in").eq("id", personId).single();
  if (cur && cur.email_opt_in !== em) patch.email_opt_in = em;
  if (cur && cur.sms_opt_in !== sm) patch.sms_opt_in = sm;
  const { error } = await supabase.rpc("update_my_profile", { p_person: personId, p_patch: patch });
  if (error) return { error: "Couldn't save. Try again." };
  revalidatePath("/app/account");
  return { ok: "Saved" };
}

/** Shout-outs opt-in, photo on class rosters, and a missing birthday (members can add it once; staff fix mistakes). */
export async function saveCommunity(personId: string, _: unknown, fd: FormData) {
  await requireContext();
  const supabase = await supabaseServer();
  const patch: Record<string, unknown> = {};
  if (fd.has("community")) { patch.shoutouts_opt_in = fd.get("shoutouts_opt_in") === "on"; patch.roster_photo = fd.get("roster_photo") === "on"; }
  const b = String(fd.get("birthday") ?? "");
  if (b) patch.birthday = b;
  const { error } = await supabase.rpc("update_my_profile", { p_person: personId, p_patch: patch });
  if (error) return { error: "Couldn't save. Try again." };
  revalidatePath("/app/account"); revalidatePath("/app");
  return { ok: "Saved" };
}

/** Whose photo this person may change: their own, their family's, or (staff) anyone in the gym. */
async function canSetPhoto(personId: string) {
  const ctx = await requireContext();
  const { me, family } = await myFamily(ctx);
  const mine = me?.id === personId || family.some((f) => f.id === personId);
  const { data: p } = await supabaseAdmin().from("people").select("id, gym_id").eq("id", personId).maybeSingle();
  if (!p || p.gym_id !== ctx.gymId || (!mine && !STAFF.includes(ctx.role))) return null;
  return p as { id: string; gym_id: string };
}

/** Me tab: save a profile photo (the phone shrinks it to a small square JPEG first). */
export async function setMyPhoto(personId: string, dataUrl: string): Promise<{ error?: string; url?: string }> {
  const p = await canSetPhoto(personId);
  if (!p) return { error: "You can only change your own photo." };
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || dataUrl.length > 600_000) return { error: "That photo didn't come through. Try another one." };
  const hash = createHash("sha256").update(m[2]).digest("hex").slice(0, 16);
  const admin = supabaseAdmin();
  const { error } = await admin.from("person_photos").upsert({ person_id: p.id, gym_id: p.gym_id, hash, mime: m[1], b64: m[2], updated_at: new Date().toISOString() });
  if (error) return { error: "Couldn't save the photo. Try again." };
  const url = `/api/photo/${p.id}?v=${hash}`;
  const { error: e2 } = await admin.from("people").update({ photo_url: url }).eq("id", p.id);
  if (e2) return { error: "Couldn't save the photo. Try again." };
  revalidatePath("/app/account"); revalidatePath("/app");
  return { url };
}

export async function removeMyPhoto(personId: string): Promise<{ error?: string }> {
  const p = await canSetPhoto(personId);
  if (!p) return { error: "You can only change your own photo." };
  const admin = supabaseAdmin();
  await admin.from("person_photos").delete().eq("person_id", p.id);
  const { error } = await admin.from("people").update({ photo_url: null }).eq("id", p.id);
  if (error) return { error: "Couldn't remove it. Try again." };
  revalidatePath("/app/account"); revalidatePath("/app");
  return {};
}
