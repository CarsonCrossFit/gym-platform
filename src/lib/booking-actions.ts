"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireContext, STAFF, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { deliverPending } from "@/lib/notify";

export type BookResult = {
  ok: boolean; status?: string; message?: string; code?: string;
  fix_label?: string | null; fix_href?: string | null; position?: number; credits_left?: number | null;
  late?: boolean; promoted?: number; credit_back?: boolean; first_name?: string; class?: string | null; time?: string | null; booking_id?: string;
};

function refresh() {
  revalidatePath("/app", "layout");
  revalidatePath("/coach", "layout");
  revalidatePath("/admin/schedule", "layout");
}
function friendly(e: { message?: string } | null) {
  const m = e?.message ?? "";
  if (/not allowed/i.test(m)) return "You can't do that for this person.";
  return m || "Something went wrong. Please try again.";
}
/** Send any queued texts / pushes after the response, so the screen updates instantly. */
function deliverSoon(gymId: string) {
  after(async () => { try { await deliverPending(gymId); } catch (e) { console.error("deliverPending", e); } });
}

/** Book a class (or join the waitlist). Members can book for themselves and their kids. Staff can override limits. */
export async function bookClass(sessionId: string, personId: string, force = false): Promise<BookResult> {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const source = ctx.role === "member" ? "app" : ctx.role === "coach" ? "coach" : "desk";
  const { data, error } = await supabase.rpc("book_class", { p_session: sessionId, p_person: personId, p_source: source, p_force: force && ctx.role !== "member" });
  if (error) return { ok: false, message: friendly(error) };
  refresh();
  return data as BookResult;
}

export async function cancelBooking(bookingId: string, waive = false): Promise<BookResult> {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("cancel_booking", { p_booking: bookingId, p_waive: waive && DESK.includes(ctx.role) });
  if (error) return { ok: false, message: friendly(error) };
  if ((data as BookResult).promoted) deliverSoon(ctx.gymId);
  refresh();
  return data as BookResult;
}

export async function checkIn(personId: string, sessionId: string | null, method: "kiosk" | "qr" | "coach" | "front_desk"): Promise<BookResult> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("check_in", { p_person: personId, p_session: sessionId, p_method: method });
  if (error) return { ok: false, message: friendly(error) };
  refresh();
  revalidatePath("/admin/people/" + personId);
  return data as BookResult;
}

export async function undoCheckIn(bookingId: string): Promise<BookResult> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("undo_check_in", { p_booking: bookingId });
  if (error) return { ok: false, message: friendly(error) };
  refresh();
  return { ok: true };
}

export async function bookAppointment(resourceId: string, personId: string, startsAt: string): Promise<BookResult> {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("book_appointment", { p_resource: resourceId, p_person: personId, p_starts_at: startsAt, p_source: ctx.role === "member" ? "app" : "desk" });
  if (error) return { ok: false, message: friendly(error) };
  deliverSoon(ctx.gymId);
  refresh();
  return data as BookResult;
}

export async function cancelAppointment(appointmentId: string): Promise<BookResult> {
  await requireContext();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("cancel_appointment", { p_appointment: appointmentId });
  if (error) return { ok: false, message: friendly(error) };
  refresh();
  return { ok: true };
}

/** Find people by name, email or phone (staff only). */
export async function searchPeople(q: string, opts: { membersOnly?: boolean } = {}) {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const t = q.trim().replace(/[%,()]/g, " ").trim();
  if (t.length < 2) return [];
  const digits = t.replace(/\D/g, "");
  const parts = t.split(/\s+/);
  let query = supabase.from("people").select("id, first_name, last_name, preferred_name, photo_url, status, household_role")
    .eq("gym_id", ctx.gymId).is("archived_at", null).limit(8);
  if (opts.membersOnly) query = query.neq("status", "lead");
  if (parts.length > 1) query = query.ilike("first_name", `${parts[0]}%`).ilike("last_name", `${parts.slice(1).join(" ")}%`);
  else query = query.or([`first_name.ilike.${t}%`, `last_name.ilike.${t}%`, `preferred_name.ilike.${t}%`, `email.ilike.${t}%`, ...(digits.length >= 4 ? [`phone.ilike.%${digits.slice(-4)}%`] : [])].join(","));
  const { data } = await query.order("first_name");
  return data ?? [];
}

/** Save this phone's push subscription for the signed-in login. */
export async function savePushSubscription(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent: string) {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  const { error } = await supabase.from("push_subscriptions").insert({
    gym_id: ctx.gymId, user_id: ctx.userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: userAgent.slice(0, 200),
  });
  return { ok: !error };
}
export async function removePushSubscription(endpoint: string) {
  await requireContext();
  const supabase = await supabaseServer();
  await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return { ok: true };
}
export async function pushPublicKey() {
  await requireContext();
  const { vapidKeys } = await import("@/lib/push");
  return (await vapidKeys()).publicKey;
}

export async function markNotificationsRead() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  if (ctx.personId) await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null).eq("gym_id", ctx.gymId);
  revalidatePath("/app", "layout");
  return { ok: true };
}
