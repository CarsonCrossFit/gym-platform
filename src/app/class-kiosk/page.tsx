import { requireContext, STAFF, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle } from "@/components/theme";
import { loadRoster, type RosterRow } from "@/lib/roster";
import { sessionsBetween, getCoaches, coachNames, tzOf, todayFor, programName } from "@/lib/schedule";
import { addDays } from "@/lib/time";
import { levelNames, liftLabel, type Section } from "@/lib/workouts";
import { guessPart } from "@/lib/workout-smart";
import { gymAppMeta } from "@/lib/app-meta";
import { cookies } from "next/headers";
import { THEME_COOKIE, themeOf } from "@/lib/app-tabs";
import { CoachKiosk, type KioskClass, type KioskScore, type KioskSkip, type KioskMode } from "./kiosk";
import type { KioskPr } from "./actions";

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
  let workout: { id: string; title: string | null; sections: Section[] } | null = null;
  let scores: KioskScore[] = [];
  let skips: KioskSkip[] = [];
  const prs: Record<string, KioskPr[]> = {};
  let todayLift: string | null = null;
  let pcts: number[] = [];
  if (picked) {
    const supabase = await supabaseServer();
    const [roster, { data: w }] = await Promise.all([
      loadRoster(ctx, picked.id),
      supabase.from("workouts").select("id, title, sections").eq("gym_id", ctx.gymId).eq("program_key", picked.program_key).eq("day", picked.local_date).maybeSingle(),
    ]);
    rows = roster?.rows ?? [];
    const ids = rows.map((r) => r.person_id);
    const [{ data: sc }, { data: sk }, { data: logs }] = await Promise.all([
      w && ids.length ? supabase.from("workout_scores").select("id, person_id, section, value, display, division, note, is_pr, prev_display").eq("workout_id", w.id).in("person_id", ids) : Promise.resolve({ data: [] }),
      w && ids.length ? supabase.from("workout_score_skips").select("person_id, section, reason").eq("workout_id", w.id).in("person_id", ids) : Promise.resolve({ data: [] }),
      ids.length ? supabase.from("lift_logs").select("person_id, lift, reps, weight_lb, on_date").eq("gym_id", ctx.gymId).in("person_id", ids).limit(5000) : Promise.resolve({ data: [] }),
    ]);
    if (w) {
      const sections = (w.sections ?? []) as Section[];
      workout = { id: w.id, title: w.title, sections };
      scores = ((sc ?? []) as KioskScore[]).map((x) => ({ ...x, value: Number(x.value) }));
      skips = (sk ?? []) as KioskSkip[];
      // today's lift: a part tagged with a lift, else a strength part whose text names one ("Back squat 5x5 @ 75%")
      const strength = sections.find((x) => x.lift) ?? sections.find((x) => x.kind === "strength" && guessPart(`${x.title}\n${x.body}`, "strength").lift);
      if (strength) {
        todayLift = strength.lift || guessPart(`${strength.title}\n${strength.body}`, "strength").lift;
        pcts = [...new Set([...`${strength.title} ${strength.body}`.matchAll(/(\d{2,3})\s*%/g)].map((m) => Number(m[1])).filter((n) => n >= 30 && n <= 110))].sort((a, b) => a - b);
      }
    }
    // everyone's best weight per lift and rep count, for the PR lens and the athlete card
    const best = new Map<string, KioskPr & { person_id: string }>();
    for (const l of (logs ?? []) as { person_id: string; lift: string; reps: number; weight_lb: number; on_date: string }[]) {
      const k = `${l.person_id}:${l.lift}:${l.reps}`;
      const wt = Number(l.weight_lb);
      const b = best.get(k);
      if (!b || wt > b.weight) best.set(k, { person_id: l.person_id, lift: l.lift, label: liftLabel(l.lift), reps: l.reps, weight: wt, on_date: l.on_date });
    }
    for (const b of best.values()) { const { person_id, ...pr } = b; (prs[person_id] ??= []).push(pr); }
  }
  // opens on Check in; near the end of class (or after) it opens on Scores
  let mode: KioskMode = "in";
  if (picked) {
    const st = new Date(picked.starts_at).getTime(), en = new Date(picked.ends_at).getTime();
    if (now > st + (en - st) * 0.55) mode = "score";
  }

  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <CoachKiosk key={picked?.id ?? day} theme={themeOf((await cookies()).get(THEME_COOKIE)?.value)}
        gymName={ctx.gymName} logo={ctx.settings.brand.logo_url ?? null} tz={tz} day={day} today={today}
        classes={classes} selected={picked?.id ?? null} rows={rows} workout={workout} scores={scores} skips={skips} prs={prs} todayLift={todayLift} pcts={pcts} initialMode={mode}
        names={levelNames(ctx.settings.rules)} canWaive={DESK.includes(ctx.role)} exitHref={ctx.role === "coach" ? "/coach" : "/admin/schedule"}
      />
    </>
  );
}
