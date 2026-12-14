import { requireContext, STAFF, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle } from "@/components/theme";
import { loadRoster, type RosterRow } from "@/lib/roster";
import { sessionsBetween, getCoaches, coachNames, tzOf, todayFor, programName } from "@/lib/schedule";
import { addDays } from "@/lib/time";
import { levelNames, type Section } from "@/lib/workouts";
import { gymAppMeta } from "@/lib/app-meta";
import { CoachKiosk, type KioskClass, type KioskScore } from "./kiosk";

export const generateMetadata = () => gymAppMeta("Class kiosk", "coach", STAFF);

/**
 * Coach kiosk: a tablet left by the whiteboard. Pick the class, tap people in, type scores, see who's here.
 * Opens on the class happening now (or the next one), and refreshes itself.
 */
export default async function ClassKioskPage({ searchParams }: { searchParams: Promise<{ s?: string; d?: string }> }) {
  const ctx = await requireContext(STAFF);
  const sp = await searchParams;
  const tz = tzOf(ctx);
  const today = todayFor(ctx);
  const day = sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) && sp.d <= today && sp.d >= addDays(today, -7) ? sp.d : today;
  const [sessions, coaches] = await Promise.all([sessionsBetween(ctx, day, addDays(day, 1)), getCoaches(ctx)]);

  // default: the class running now (from 20 min before to 45 min after), else the next one today, else the last one
  const now = new Date().getTime();
  const live = sessions.filter((s) => now >= new Date(s.starts_at).getTime() - 20 * 60000 && now <= new Date(s.ends_at).getTime() + 45 * 60000);
  const mine = live.find((s) => ctx.personId && s.coach_ids.includes(ctx.personId));
  const picked = sessions.find((s) => s.id === sp.s)
    ?? mine ?? live[live.length - 1]
    ?? sessions.find((s) => new Date(s.starts_at).getTime() > now)
    ?? sessions[sessions.length - 1] ?? null;

  const classes: KioskClass[] = sessions.map((s) => ({
    id: s.id, name: s.name, starts_at: s.starts_at, ends_at: s.ends_at, program: s.program_key, programName: programName(ctx, s.program_key),
    booked: s.booked_count, here: s.attended_count, capacity: s.capacity, coach: coachNames(s.coach_ids, coaches) || "", mine: !!ctx.personId && s.coach_ids.includes(ctx.personId),
  }));

  let rows: RosterRow[] = [];
  let workout: { id: string; title: string | null; sections: Section[]; notes: string | null } | null = null;
  let scores: KioskScore[] = [];
  if (picked) {
    const supabase = await supabaseServer();
    const [roster, { data: w }] = await Promise.all([
      loadRoster(ctx, picked.id),
      supabase.from("workouts").select("id, title, sections").eq("gym_id", ctx.gymId).eq("program_key", picked.program_key).eq("day", picked.local_date).maybeSingle(),
    ]);
    rows = roster?.rows ?? [];
    if (w) {
      const ids = rows.map((r) => r.person_id);
      const [{ data: n }, { data: sc }] = await Promise.all([
        supabase.from("workout_notes").select("notes").eq("workout_id", w.id).maybeSingle(),
        ids.length ? supabase.from("workout_scores").select("id, person_id, section, display, division, note, is_pr, prev_display").eq("workout_id", w.id).in("person_id", ids) : Promise.resolve({ data: [] }),
      ]);
      workout = { id: w.id, title: w.title, sections: (w.sections ?? []) as Section[], notes: n?.notes || null };
      scores = (sc ?? []) as KioskScore[];
    }
  }

  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <CoachKiosk key={picked?.id ?? day}
        gymName={ctx.gymName} logo={ctx.settings.brand.logo_url ?? null} tz={tz} day={day} today={today}
        classes={classes} selected={picked?.id ?? null} rows={rows} workout={workout} scores={scores}
        names={levelNames(ctx.settings.rules)} canWaive={DESK.includes(ctx.role)} exitHref={ctx.role === "coach" ? "/coach" : "/admin/schedule"}
      />
    </>
  );
}
