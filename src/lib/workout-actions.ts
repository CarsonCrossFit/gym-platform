"use server";
import { revalidatePath } from "next/cache";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { parseScore, SECTION_KINDS, SCORE_TYPES, LIFTS, type Section, type ScoreType } from "@/lib/workouts";
import { zonedTime } from "@/lib/time";

export type R = { error?: string; ok?: string };
type Blocked = { ok?: boolean; code?: string; message?: string; is_pr?: boolean; first?: boolean; previous?: string | number | null };

const refresh = () => { for (const p of ["/admin/workouts", "/coach/workouts", "/app/workout", "/app/lifts", "/tv", "/app"]) revalidatePath(p); };

/** Coach / admin: create or update the workout for one program on one day. */
export async function saveWorkout(input: {
  id?: string | null; program_key: string; day: string; title: string; sections: Section[]; benchmark: string;
  notes: string; is_published: boolean; release: "evening" | "now" | "custom"; release_at?: string;
}): Promise<R & { id?: string }> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) return { error: "Pick a day." };
  const kinds = SECTION_KINDS.map((k) => k.key) as string[];
  const scores = SCORE_TYPES.map((k) => k.key) as string[];
  const lifts = LIFTS.map((l) => l.key) as string[];
  const sections: Section[] = [];
  for (const s of input.sections) {
    if (!s.body.trim() && !s.title.trim()) continue;
    if (!kinds.includes(s.kind) || !scores.includes(s.score)) return { error: "Something's off with a part. Pick its type again." };
    const lift = s.score === "load" && s.lift && lifts.includes(s.lift) ? s.lift : null;
    const reps = lift ? Math.min(20, Math.max(1, Math.round(Number(s.reps) || 1))) : null;
    const cap = s.cap_min ? Math.max(1, Math.round(Number(s.cap_min))) : null;
    sections.push({ kind: s.kind, title: s.title.trim(), body: s.body.trim(), score: s.score, lift, reps, cap_min: cap, scaling: (s.scaling ?? "").trim() || null });
  }
  if (!sections.length) return { error: "Add at least one part with something in it." };
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  let visible_from: string | null = null;
  if (input.release === "now") visible_from = new Date().toISOString();
  if (input.release === "custom") {
    const m = (input.release_at ?? "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (!m) return { error: "Pick when members can see it." };
    visible_from = zonedTime(m[1], m[2], tz).toISOString();
  }
  const row = {
    gym_id: ctx.gymId, program_key: input.program_key, day: input.day, title: input.title.trim() || null, sections,
    benchmark: input.benchmark.trim() || null, is_published: input.is_published, visible_from, created_by: ctx.userId,
  };
  const { data, error } = input.id
    ? await supabase.from("workouts").update(row).eq("id", input.id).select("id").single()
    : await supabase.from("workouts").upsert(row, { onConflict: "gym_id,program_key,day" }).select("id").single();
  if (error || !data) return { error: error?.message ?? "Couldn't save." };
  await supabase.from("workout_notes").upsert({ workout_id: data.id, gym_id: ctx.gymId, notes: input.notes.trim() });
  refresh();
  return { ok: input.is_published ? "Saved and posted." : "Saved as a draft. Members can't see it yet.", id: data.id };
}

export async function deleteWorkout(id: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("workouts").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Deleted." };
}

/** Copy one day's workout to another day (same program). */
export async function copyWorkout(id: string, toDay: string): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data: w } = await supabase.from("workouts").select("*").eq("id", id).single();
  if (!w) return { error: "Workout not found." };
  const { error } = await supabase.from("workouts").upsert({
    gym_id: ctx.gymId, program_key: w.program_key, day: toDay, title: w.title, sections: w.sections, benchmark: w.benchmark, is_published: w.is_published, created_by: ctx.userId,
  }, { onConflict: "gym_id,program_key,day" });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Copied." };
}

/** Member (or staff for a member): log a score for one scored part. */
export async function logScore(workoutId: string, section: number, personId: string, type: ScoreType, raw: string, division: string, note?: string): Promise<R & { pr?: boolean; first?: boolean; previous?: string | null; display?: string }> {
  await requireContext();
  const parsed = parseScore(type, raw);
  if ("error" in parsed) return { error: parsed.error };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("log_score", { p_workout: workoutId, p_section: section, p_person: personId, p_value: parsed.value, p_display: parsed.display, p_division: division, p_note: note ?? null });
  if (error) return { error: error.message === "Not allowed" ? "You can only log your own scores." : error.message };
  const r = data as Blocked;
  if (r.code) return { error: r.message };
  refresh();
  return { ok: r.is_pr ? "New PR!" : "Logged.", pr: !!r.is_pr, first: !!r.first, previous: (r.previous as string) ?? null, display: parsed.display };
}

export async function deleteScore(id: string): Promise<R> {
  await requireContext();
  const supabase = await supabaseServer();
  const { error } = await supabase.from("workout_scores").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Removed." };
}

export async function logLift(personId: string, lift: string, reps: number, weight: number, date?: string): Promise<R & { pr?: boolean; first?: boolean; previous?: number | null }> {
  await requireContext();
  if (!LIFTS.some((l) => l.key === lift)) return { error: "Pick a lift." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("log_lift", { p_person: personId, p_lift: lift, p_reps: reps, p_weight: weight, p_date: date || null, p_note: null });
  if (error) return { error: error.message === "Not allowed" ? "You can only log your own lifts." : error.message };
  const r = data as Blocked;
  if (r.code) return { error: r.message };
  refresh();
  return { ok: r.is_pr ? "New PR!" : r.first ? "First one logged." : "Logged.", pr: !!r.is_pr, first: !!r.first, previous: (r.previous as number) ?? null };
}

export async function deleteLift(id: string): Promise<R> {
  await requireContext();
  const supabase = await supabaseServer();
  const { error } = await supabase.from("lift_logs").delete().eq("id", id).is("score_id", null);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Removed." };
}
