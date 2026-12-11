import "server-only";
import { painLabel } from "@/lib/pain";
import { supabaseServer } from "./supabase/server";
import type { GymContext } from "./context";
import { memberFlags, type Flag } from "./flags";
import { SESSION_COLS, type Session } from "./schedule";

export type RosterRow = {
  booking_id: string; person_id: string; name: string; first_name: string; photo: string | null; status: string;
  flags: Flag[]; position: number | null; checked_in_at: string | null; risk: string; person_status: string;
  /** Today's "how are you feeling" check-in, if they did one. */
  feeling: { energy: number | null; sleep: number | null; soreness: number | null; note: string | null; pain: string[] } | null;
};

/** A class with everyone booked / waitlisted / checked in, and coach-safe flags (never dollar amounts). */
export async function loadRoster(ctx: GymContext, sessionId: string) {
  const supabase = await supabaseServer();
  await supabase.rpc("mark_no_shows", { p_gym: ctx.gymId });
  const { data: s } = await supabase.from("class_sessions").select(SESSION_COLS).eq("id", sessionId).eq("gym_id", ctx.gymId).maybeSingle();
  if (!s) return null;
  const session = s as Session;
  const { data: bks } = await supabase.from("bookings")
    .select("id, status, person_id, waitlisted_at, checked_in_at, created_at, people(first_name, last_name, preferred_name, photo_url, status, risk, birthday, joined_on, injury_note, foundations_status)")
    .eq("session_id", sessionId).order("waitlisted_at", { nullsFirst: true }).order("created_at");
  const ids = (bks ?? []).map((b) => b.person_id);
  const [{ data: ws }, { data: prior }, { data: well }] = ids.length ? await Promise.all([
    supabase.from("people_waiver_status").select("person_id, waiver_status").in("person_id", ids),
    supabase.from("check_ins").select("person_id").in("person_id", ids).lt("checked_in_at", new Date(new Date(session.starts_at).getTime() - 3 * 3600000).toISOString()).limit(5000),
    supabase.from("wellness_checkins").select("person_id, energy, sleep, soreness, note, pain").in("person_id", ids).eq("on_date", session.local_date),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const feel = new Map((well ?? []).map((w) => [w.person_id, { energy: w.energy, sleep: w.sleep, soreness: w.soreness, note: w.note, pain: (w.pain ?? []) as string[] }]));
  const waiver = new Map((ws ?? []).map((w) => [w.person_id, w.waiver_status as string]));
  const seen = new Set((prior ?? []).map((p) => p.person_id));
  let pos = 0;
  const rows: RosterRow[] = (bks ?? []).map((b) => {
    const p = b.people as unknown as { first_name: string; last_name: string; preferred_name: string | null; photo_url: string | null; status: string; risk: string; birthday: string | null; joined_on: string | null; injury_note: string | null; foundations_status: string };
    const flags = memberFlags(p, waiver.get(b.person_id) ?? "missing");
    if (!seen.has(b.person_id)) flags.unshift({ label: "First class", tone: "green" });
    if (p.foundations_status === "required" && ctx.settings.rules.foundations_required !== false) flags.push({ label: "In Foundations", tone: "violet" });
    const f = feel.get(b.person_id) ?? null;
    if (f?.pain.length) flags.unshift({ label: `Pain: ${f.pain.map(painLabel).join(", ").toLowerCase()}`, tone: "red" });
    if (f?.soreness != null && f.soreness >= 4) flags.push({ label: "Feeling sore", tone: "yellow" });
    if (f?.energy != null && f.energy <= 2) flags.push({ label: "Low energy", tone: "yellow" });
    if (f?.sleep != null && f.sleep <= 2) flags.push({ label: "Slept badly", tone: "yellow" });
    return {
      booking_id: b.id, person_id: b.person_id, name: `${p.preferred_name || p.first_name} ${p.last_name}`.trim(), first_name: p.preferred_name || p.first_name,
      photo: p.photo_url, status: b.status, flags, position: b.status === "waitlisted" ? ++pos : null, checked_in_at: b.checked_in_at, risk: p.risk, person_status: p.status,
      feeling: f,
    };
  });
  // waitlist keeps its order; everyone else alphabetical so rows don't jump around while checking in
  rows.sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.position ? 0 : a.name.localeCompare(b.name)));
  return { session, rows };
}
