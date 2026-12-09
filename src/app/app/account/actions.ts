"use server";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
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
