import "server-only";
import { supabaseServer, supabaseAdmin } from "./supabase/server";
import type { GymContext } from "./context";
import { localDate, addDays } from "./time";

export type Session = {
  id: string; gym_id: string; template_id: string | null; local_date: string; program_key: string; name: string;
  starts_at: string; ends_at: string; capacity: number; room: string | null; coach_ids: string[]; status: "scheduled" | "cancelled";
  cancel_reason: string | null; note: string | null; booked_count: number; waitlist_count: number; attended_count: number; is_modified: boolean;
  min_age?: number | null; max_age?: number | null;
};
export const SESSION_COLS = "id, gym_id, template_id, local_date, program_key, name, starts_at, ends_at, capacity, room, coach_ids, status, cancel_reason, note, booked_count, waitlist_count, attended_count, is_modified, min_age, max_age";

export const tzOf = (ctx: GymContext) => ctx.settings.contact.timezone || "America/Los_Angeles";
export const todayFor = (ctx: GymContext) => localDate(new Date(), tzOf(ctx));
export const rule = (ctx: GymContext, k: string, d: number) => { const v = Number(ctx.settings.rules?.[k]); return Number.isFinite(v) ? v : d; };

/** Makes sure dated classes exist through the booking window (idempotent). Done at most every 10 minutes per gym on a
 *  server, since the nightly job and every schedule change already do it; this only fills the window as days roll on. */
const lastEnsured = new Map<string, number>();
export async function ensureSessions(ctx: GymContext) {
  const at = lastEnsured.get(ctx.gymId) ?? 0;
  if (Date.now() - at < 10 * 60 * 1000) return;
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("generate_sessions", { p_gym: ctx.gymId });
  if (!error) lastEnsured.set(ctx.gymId, Date.now());
}

export async function sessionsBetween(ctx: GymContext, from: string, toExclusive: string, opts: { includeCancelled?: boolean } = {}) {
  const supabase = await supabaseServer();
  let q = supabase.from("class_sessions").select(SESSION_COLS).eq("gym_id", ctx.gymId).gte("local_date", from).lt("local_date", toExclusive).order("starts_at");
  if (!opts.includeCancelled) q = q.eq("status", "scheduled");
  const { data } = await q;
  return (data ?? []) as Session[];
}

/** People who can coach: anyone tagged "coach", plus staff logins linked to a person. */
export async function getCoaches(ctx: GymContext) {
  // Coach names show on the member schedule, but members can't read other people's profiles,
  // so this reads with the server key and returns names and photos only (ctx proves gym membership).
  const supabase = supabaseAdmin();
  const [{ data: tagged }, { data: staff }] = await Promise.all([
    supabase.from("people").select("id, first_name, last_name, photo_url").eq("gym_id", ctx.gymId).contains("tags", ["coach"]).is("archived_at", null),
    supabase.from("gym_users").select("person_id, role, people(id, first_name, last_name, photo_url)").eq("gym_id", ctx.gymId).in("role", ["owner", "manager", "coach"]).not("person_id", "is", null),
  ]);
  const map = new Map<string, { id: string; name: string; first: string; photo: string | null }>();
  for (const p of tagged ?? []) map.set(p.id, { id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), first: p.first_name, photo: p.photo_url });
  for (const s of staff ?? []) {
    const p = s.people as unknown as { id: string; first_name: string; last_name: string; photo_url: string | null } | null;
    if (p) map.set(p.id, { id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), first: p.first_name, photo: p.photo_url });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export type Coach = Awaited<ReturnType<typeof getCoaches>>[number];

export const coachNames = (ids: string[], coaches: Coach[], first = true) =>
  ids.map((id) => coaches.find((c) => c.id === id)).filter(Boolean).map((c) => (first ? c!.first.replace(/ \(sample\)$/, "") : c!.name)).join(" & ");

/** Program colors for calendar chips (identity only; text stays in ink colors). */
export const PROGRAM_COLOR: Record<string, string> = {
  crossfit: "#2563eb", open_gym: "#64748b", oly: "#9333ea", bootcamp: "#ea580c", youth: "#059669",
  foundations: "#db2777", pt: "#0891b2", recovery: "#ca8a04", nutrition: "#65a30d",
};
export const programColor = (k: string) => PROGRAM_COLOR[k] ?? "#6b7280";
export const programName = (ctx: GymContext, k: string) => ctx.settings.programs.find((p) => p.key === k)?.name ?? k;

/** Booking-window days for the member date strip. */
export function bookableDays(ctx: GymContext) {
  const today = todayFor(ctx);
  const n = Math.max(1, Math.min(14, rule(ctx, "booking_window_days", 7)));
  return Array.from({ length: n + 1 }, (_, i) => addDays(today, i));
}
