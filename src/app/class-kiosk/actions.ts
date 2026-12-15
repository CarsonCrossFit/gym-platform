"use server";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { LIFTS, liftLabel, parseScore, type ScoreType } from "@/lib/workouts";

export type KioskPr = { lift: string; label: string; reps: number; weight: number; on_date: string };

/** Coach kiosk: one member's best lifts (best weight per lift + rep count) and their 1-rep maxes for the % table. */
export async function kioskPrs(personId: string): Promise<{ best: KioskPr[]; maxes: Record<string, number> } | { error: string }> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("lift_logs").select("lift, reps, weight_lb, on_date").eq("gym_id", ctx.gymId).eq("person_id", personId).limit(2000);
  if (error) return { error: error.message };
  const best = new Map<string, KioskPr>();
  for (const l of data ?? []) {
    const k = `${l.lift}:${l.reps}`;
    const w = Number(l.weight_lb);
    const b = best.get(k);
    if (!b || w > b.weight) best.set(k, { lift: l.lift, label: liftLabel(l.lift), reps: l.reps, weight: w, on_date: l.on_date });
  }
  const order = new Map<string, number>(LIFTS.map((l, i) => [l.key, i]));
  const list = [...best.values()].sort((a, b) => (order.get(a.lift) ?? 99) - (order.get(b.lift) ?? 99) || a.label.localeCompare(b.label) || a.reps - b.reps);
  const maxes = Object.fromEntries(list.filter((p) => p.reps === 1).map((p) => [p.lift, p.weight]));
  return { best: list, maxes };
}

export type SkipReason = "no_score" | "left_early";
type Res = { error: string } | { ok: true };

/**
 * Coach kiosk: save one athlete's score. Same rules as the member logger (log_score), but it doesn't re-render
 * the page, so the kiosk can move to the next athlete at once and save in the background.
 */
export async function kioskScore(workoutId: string, section: number, personId: string, type: ScoreType, raw: string, division: string): Promise<{ id: string; pr: boolean; display: string; value: number } | { error: string }> {
  await requireContext(STAFF);
  const parsed = parseScore(type, raw);
  if ("error" in parsed) return { error: parsed.error };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("log_score", { p_workout: workoutId, p_section: section, p_person: personId, p_value: parsed.value, p_display: parsed.display, p_division: division, p_note: null });
  if (error) return { error: error.message };
  const r = (data ?? {}) as { id?: string; is_pr?: boolean; code?: string; message?: string };
  if (r.code) return { error: r.message ?? "Couldn't save that score." };
  return { id: r.id ?? "", pr: !!r.is_pr, display: parsed.display, value: parsed.value };
}

/** Coach kiosk: "Do not score" (no score / left early). Takes away a score they already had for that part. */
export async function kioskSkip(workoutId: string, section: number, personId: string, reason: SkipReason): Promise<Res> {
  const ctx = await requireContext(STAFF);
  if (reason !== "no_score" && reason !== "left_early") return { error: "Pick a reason." };
  const supabase = await supabaseServer();
  const del = await supabase.from("workout_scores").delete().eq("gym_id", ctx.gymId).eq("workout_id", workoutId).eq("section", section).eq("person_id", personId);
  if (del.error) return { error: del.error.message };
  const { error } = await supabase.from("workout_score_skips").upsert(
    { gym_id: ctx.gymId, workout_id: workoutId, section, person_id: personId, reason, created_by: ctx.userId },
    { onConflict: "workout_id,section,person_id" },
  );
  return error ? { error: error.message } : { ok: true };
}

/** Coach kiosk: clear an athlete's score and any "Do not score" mark for one part. */
export async function kioskClear(workoutId: string, section: number, personId: string): Promise<Res> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const [a, b] = await Promise.all([
    supabase.from("workout_scores").delete().eq("gym_id", ctx.gymId).eq("workout_id", workoutId).eq("section", section).eq("person_id", personId),
    supabase.from("workout_score_skips").delete().eq("gym_id", ctx.gymId).eq("workout_id", workoutId).eq("section", section).eq("person_id", personId),
  ]);
  const err = a.error ?? b.error;
  return err ? { error: err.message } : { ok: true };
}
