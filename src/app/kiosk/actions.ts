"use server";
import { revalidatePath } from "next/cache";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { memberFlags } from "@/lib/flags";
import { fmtTime } from "@/lib/time";

export type KioskResult =
  | { kind: "welcome"; first_name: string; photo: string | null; line: string; flags: { label: string; tone: string }[] }
  | { kind: "choose"; person_id: string; first_name: string; photo: string | null; choices: { id: string; label: string; full: boolean }[] }
  | { kind: "error"; message: string };

const tzOf = (c: Awaited<ReturnType<typeof requireContext>>) => c.settings.contact.timezone || "America/Los_Angeles";

export async function kioskByCode(raw: string): Promise<KioskResult> {
  const ctx = await requireContext(DESK);
  const code = raw.trim().replace(/^gymos-checkin:/i, "");
  if (!/^[a-f0-9]{8,32}$/i.test(code)) return { kind: "error", message: "That code didn't scan. Try again or search your name." };
  const supabase = await supabaseServer();
  const { data: id } = await supabase.rpc("person_by_checkin_code", { p_gym: ctx.gymId, p_code: code.toLowerCase() });
  if (!id) return { kind: "error", message: "We couldn't find that code. Search your name instead." };
  return kioskStart(id as string, "qr");
}

/** Step 1: if they're booked into a class around now, check them in. Otherwise offer the classes happening now. */
export async function kioskStart(personId: string, method: "kiosk" | "qr" = "kiosk"): Promise<KioskResult> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const now = Date.now();
  const { data: p } = await supabase.from("people").select("id, first_name, preferred_name, photo_url").eq("id", personId).eq("gym_id", ctx.gymId).maybeSingle();
  if (!p) return { kind: "error", message: "We couldn't find you. Please see the front desk." };
  const { data: mine } = await supabase.from("bookings").select("id, status, class_sessions!inner(id, starts_at, ends_at, status)")
    .eq("person_id", personId).in("status", ["booked", "attended", "no_show"])
    .gte("class_sessions.ends_at", new Date(now).toISOString()).lte("class_sessions.starts_at", new Date(now + 60 * 60000).toISOString());
  if ((mine ?? []).some((b) => (b.class_sessions as unknown as { status: string }).status === "scheduled")) return kioskFinish(personId, null, method);
  const { data: soon } = await supabase.from("class_sessions").select("id, name, starts_at, capacity, booked_count").eq("gym_id", ctx.gymId).eq("status", "scheduled")
    .gte("starts_at", new Date(now - 20 * 60000).toISOString()).lte("starts_at", new Date(now + 60 * 60000).toISOString()).order("starts_at");
  if (!soon?.length) return kioskFinish(personId, null, method);
  return {
    kind: "choose", person_id: personId, first_name: p.preferred_name || p.first_name, photo: p.photo_url,
    choices: soon.map((s) => ({ id: s.id, label: `${s.name} · ${fmtTime(s.starts_at, tz)}`, full: s.booked_count >= s.capacity })),
  };
}

/** Step 2: check in (to a class, or open gym when sessionId is null). */
export async function kioskFinish(personId: string, sessionId: string | null, method: "kiosk" | "qr" = "kiosk"): Promise<KioskResult> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: r, error } = await supabase.rpc("check_in", { p_person: personId, p_session: sessionId, p_method: method });
  const { data: p } = await supabase.from("people").select("first_name, preferred_name, photo_url, status, risk, birthday, joined_on, injury_note, foundations_status").eq("id", personId).single();
  const { data: ws } = await supabase.from("people_waiver_status").select("waiver_status").eq("person_id", personId).maybeSingle();
  const res = r as { ok: boolean; message?: string; class?: string | null; time?: string | null; status?: string } | null;
  if (error || !res?.ok) {
    const waiver = ws?.waiver_status !== "current";
    return { kind: "error", message: waiver ? `Hi ${p?.preferred_name || p?.first_name || "there"}! We need a signed waiver first. Please see the front desk (it takes a minute).` : res?.message || "Please see the front desk." };
  }
  revalidatePath("/admin/schedule", "layout");
  const flags = memberFlags(p!, ws?.waiver_status ?? "missing")
    .filter((f) => ["Payment issue", "Waiver missing", "Waiver out of date", "Birthday this week", "Birthday today 🎂", "New member"].includes(f.label))
    .map((f) => f.label === "Payment issue" ? { label: "Please stop by the front desk about your account", tone: "yellow" } : f);
  if (p?.foundations_status === "required" && ctx.settings.rules.foundations_required !== false) flags.push({ label: "Foundations in progress", tone: "violet" });
  return {
    kind: "welcome", first_name: p!.preferred_name || p!.first_name, photo: p!.photo_url, flags,
    line: res.status === "already" ? `You're already checked in${res.class ? ` to ${res.class}` : ""}.` : res.class ? `You're checked in to ${res.class} at ${res.time}.` : "You're checked in. Have a great session!",
  };
}

export async function kioskSearch(q: string) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const t = q.trim().replace(/[%,()]/g, " ").trim();
  if (t.length < 2) return [];
  const parts = t.split(/\s+/);
  let query = supabase.from("people").select("id, first_name, last_name, preferred_name, photo_url").eq("gym_id", ctx.gymId).is("archived_at", null).neq("status", "lead").limit(8);
  query = parts.length > 1 ? query.ilike("first_name", `${parts[0]}%`).ilike("last_name", `${parts.slice(1).join(" ")}%`)
    : query.or(`first_name.ilike.${t}%,last_name.ilike.${t}%,preferred_name.ilike.${t}%`);
  const { data } = await query.order("first_name");
  // last initial only, so the screen doesn't show full names to the room
  return (data ?? []).map((p) => ({ id: p.id, name: `${p.preferred_name || p.first_name} ${p.last_name ? p.last_name[0] + "." : ""}`.trim(), photo: p.photo_url }));
}
