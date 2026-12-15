"use server";
import { revalidatePath } from "next/cache";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { parseScore, SECTION_KINDS, SCORE_TYPES, LIFTS, FORMATS, type Section, type ScoreType, type Format } from "@/lib/workouts";
import { zonedTime } from "@/lib/time";

export type R = { error?: string; ok?: string };
type Blocked = { ok?: boolean; code?: string; message?: string; is_pr?: boolean; first?: boolean; previous?: string | number | null };

/** Checks and tidies the parts a coach built. Shared by saving a workout and saving templates. */
function cleanSections(input: Section[], keepEmpty = false): Section[] | { error: string } {
  const kinds = SECTION_KINDS.map((k) => k.key) as string[];
  const scores = SCORE_TYPES.map((k) => k.key) as string[];
  const lifts = LIFTS.map((l) => l.key) as string[];
  const formats = FORMATS.map((f) => f.key) as string[];
  const out: Section[] = [];
  for (const s of input ?? []) {
    const body = String(s.body ?? "").trim(), title = String(s.title ?? "").trim();
    if (!keepEmpty && !body && !title) continue;
    if (!kinds.includes(s.kind) || !scores.includes(s.score)) return { error: "Something's off with a part. Pick its type again." };
    const lift = s.score === "load" && s.lift && lifts.includes(s.lift) ? s.lift : null;
    const reps = lift ? Math.min(20, Math.max(1, Math.round(Number(s.reps) || 1))) : null;
    const cap = s.cap_min ? Math.min(600, Math.max(1, Math.round(Number(s.cap_min)))) : null;
    const format = s.format && formats.includes(s.format) ? (s.format as Format) : null;
    // other levels' versions, by level key (any of the gym's levels; see Settings > Workout levels)
    const main = typeof s.main === "string" && /^[a-z0-9_]{1,24}$/.test(s.main) ? s.main : null;
    const lv = Object.fromEntries(Object.entries(s.levels ?? {})
      .filter(([k, v]) => /^[a-z0-9_]{1,24}$/.test(k) && k !== (main ?? "rx") && typeof v === "string" && v.trim())
      .slice(0, 8).map(([k, v]) => [k, String(v).trim().slice(0, 4000)]));
    const part: Section = { kind: s.kind, title, body, score: s.score, lift, reps, cap_min: cap, scaling: String(s.scaling ?? "").trim() || null, format };
    if (Object.keys(lv).length) { part.levels = lv; if (main) part.main = main; if (s.stack === true) part.stack = true; }
    if (s.tv === false) part.tv = false;
    out.push(part);
  }
  return out;
}

const refresh = () => { for (const p of ["/admin/workouts", "/coach/workouts", "/app/workout", "/app/lifts", "/tv", "/app"]) revalidatePath(p); };

/** Coach / admin: create or update the workout for one program on one day. */
export async function saveWorkout(input: {
  id?: string | null; program_key: string; day: string; title: string; sections: Section[]; benchmark: string;
  notes: string; is_published: boolean; release: "evening" | "now" | "custom"; release_at?: string;
}): Promise<R & { id?: string }> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) return { error: "Pick a day." };
  const cleaned = cleanSections(input.sections);
  if ("error" in cleaned) return cleaned;
  const sections = cleaned;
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

// ---------------------------------------------------------------------
// Templates: save a part (or a whole workout) once, load it into any day.
// ---------------------------------------------------------------------
export type Template = { id: string; kind: "section" | "workout"; name: string; data: { sections: Section[]; title?: string; benchmark?: string; notes?: string } };

export async function saveTemplate(kind: "section" | "workout", name: string, data: Template["data"]): Promise<R & { template?: Template }> {
  const ctx = await requireContext(STAFF);
  const n = name.trim().slice(0, 80);
  if (!n) return { error: "Give the template a name." };
  const cleaned = cleanSections(data.sections, true);
  if ("error" in cleaned) return cleaned;
  if (!cleaned.length) return { error: "There's nothing to save yet." };
  if (kind === "section" && cleaned.length !== 1) return { error: "A part template holds one part." };
  const row = {
    gym_id: ctx.gymId, kind, name: n, created_by: ctx.userId,
    data: { sections: cleaned, title: (data.title ?? "").trim() || undefined, benchmark: (data.benchmark ?? "").trim() || undefined, notes: (data.notes ?? "").trim() || undefined },
  };
  const supabase = await supabaseServer();
  const { data: t, error } = await supabase.from("workout_templates").upsert(row, { onConflict: "gym_id,kind,name" }).select("id, kind, name, data").single();
  if (error || !t) return { error: error?.message ?? "Couldn't save the template." };
  return { ok: `Saved “${n}”. Load it from Templates on any day.`, template: t as Template };
}

export async function deleteTemplate(id: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("workout_templates").delete().eq("id", id);
  if (error) return { error: error.message };
  return { ok: "Template deleted." };
}

/** Editor "Copy from...": another day's workout (any program) to load into the editor. Staff only. */
export async function loadWorkoutFrom(day: string, program: string): Promise<R & { w?: { title: string; sections: Section[]; benchmark: string; notes: string } }> {
  const ctx = await requireContext(STAFF);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Pick a day." };
  const supabase = await supabaseServer();
  const { data: w } = await supabase.from("workouts").select("id, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("program_key", program).eq("day", day).maybeSingle();
  if (!w) return { error: "Nothing was programmed that day." };
  const { data: n } = await supabase.from("workout_notes").select("notes").eq("workout_id", w.id).maybeSingle();
  return { ok: "Loaded.", w: { title: w.title ?? "", sections: (w.sections ?? []) as Section[], benchmark: w.benchmark ?? "", notes: n?.notes ?? "" } };
}

// ---------------------------------------------------------------------
// Calendar: copy and paste days, paste text for several days, undo.
// Everything saved here is a draft until someone posts it. Days that already have scores are never replaced.
// ---------------------------------------------------------------------
type Replaced = { id: string; title: string | null; sections: Section[]; benchmark: string | null; is_published: boolean; visible_from: string | null; notes: string | null };
export type DaysUndo = { program: string; created: string[]; replaced: Replaced[] };
export type DaysResult = R & { saved?: string[]; kept?: { day: string; why: "scores" | "taken" }[]; undo?: DaysUndo };
type DayRow = { day: string; title: string | null; sections: Section[]; benchmark: string | null; notes?: string };
const YMD = /^\d{4}-\d{2}-\d{2}$/;

async function putDays(program: string, rows: DayRow[], replace: boolean): Promise<DaysResult> {
  const ctx = await requireContext(STAFF);
  if (!ctx.settings.programs.some((p) => p.key === program)) return { error: "Pick a program." };
  const list = rows.filter((r) => YMD.test(r.day) && r.sections.length).slice(0, 42);
  if (!list.length) return { error: "There's nothing to save." };
  const supabase = await supabaseServer();
  const { data: have } = await supabase.from("workouts").select("id, day, title, sections, benchmark, is_published, visible_from, workout_scores(count)")
    .eq("gym_id", ctx.gymId).eq("program_key", program).in("day", list.map((r) => r.day));
  const byDay = new Map((have ?? []).map((w) => [w.day as string, w]));
  const { data: oldNotes } = byDay.size ? await supabase.from("workout_notes").select("workout_id, notes").in("workout_id", [...byDay.values()].map((w) => w.id)) : { data: [] };
  const notesOf = new Map((oldNotes ?? []).map((n) => [n.workout_id as string, (n.notes as string) ?? null]));
  const undo: DaysUndo = { program, created: [], replaced: [] };
  const saved: string[] = [], kept: { day: string; why: "scores" | "taken" }[] = [];
  for (const r of list) {
    const old = byDay.get(r.day);
    const scores = (old?.workout_scores as unknown as { count: number }[] | undefined)?.[0]?.count ?? 0;
    if (old && scores > 0) { kept.push({ day: r.day, why: "scores" }); continue; }
    if (old && !replace) { kept.push({ day: r.day, why: "taken" }); continue; }
    const row = { gym_id: ctx.gymId, program_key: program, day: r.day, title: r.title, sections: r.sections, benchmark: r.benchmark, is_published: false, visible_from: null, created_by: ctx.userId };
    const { data, error } = old
      ? await supabase.from("workouts").update(row).eq("id", old.id).select("id").single()
      : await supabase.from("workouts").insert(row).select("id").single();
    if (error || !data) return { error: error?.message ?? "Couldn't save.", saved, undo };
    if (old) undo.replaced.push({ id: old.id, title: old.title, sections: old.sections as Section[], benchmark: old.benchmark, is_published: old.is_published, visible_from: old.visible_from, notes: notesOf.get(old.id) ?? null });
    else undo.created.push(data.id);
    if (r.notes !== undefined) await supabase.from("workout_notes").upsert({ workout_id: data.id, gym_id: ctx.gymId, notes: r.notes });
    saved.push(r.day);
  }
  if (saved.length) refresh();
  const n = saved.length;
  const ok = n ? `Saved ${n} day${n === 1 ? "" : "s"} as draft${n === 1 ? "" : "s"}. Members see ${n === 1 ? "it" : "them"} once you post.` : "Nothing changed.";
  return { ok, saved, kept, undo };
}

/** Copy days (same or another program). pairs: from-day -> to-day. */
export async function copyDays(input: { fromProgram: string; toProgram: string; pairs: { from: string; to: string }[]; replace: boolean }): Promise<DaysResult> {
  const ctx = await requireContext(STAFF);
  const pairs = (input.pairs ?? []).filter((p) => YMD.test(p.from) && YMD.test(p.to)).slice(0, 42);
  if (!pairs.length) return { error: "Pick the days to copy." };
  const supabase = await supabaseServer();
  const { data: src } = await supabase.from("workouts").select("id, day, title, sections, benchmark")
    .eq("gym_id", ctx.gymId).eq("program_key", input.fromProgram).in("day", [...new Set(pairs.map((p) => p.from))]);
  if (!src?.length) return { error: "Those days have no workout to copy." };
  const { data: notes } = await supabase.from("workout_notes").select("workout_id, notes").in("workout_id", src.map((w) => w.id));
  const noteOf = new Map((notes ?? []).map((n) => [n.workout_id as string, (n.notes as string) ?? ""]));
  const byDay = new Map(src.map((w) => [w.day as string, w]));
  const rows: DayRow[] = [];
  for (const p of pairs) {
    const w = byDay.get(p.from);
    if (!w || (p.from === p.to && input.fromProgram === input.toProgram)) continue;
    rows.push({ day: p.to, title: w.title, sections: w.sections as Section[], benchmark: w.benchmark, notes: noteOf.get(w.id) ?? "" });
  }
  return putDays(input.toProgram, rows, input.replace);
}

/** Text pasted from anywhere, already split into days and parts on the screen. */
export async function saveTextDays(input: { program: string; days: { day: string; title?: string | null; sections: Section[] }[]; replace: boolean }): Promise<DaysResult> {
  const rows: DayRow[] = [];
  for (const d of input.days ?? []) {
    const cleaned = cleanSections(d.sections);
    if ("error" in cleaned) return cleaned;
    if (cleaned.length) rows.push({ day: d.day, title: String(d.title ?? "").trim().slice(0, 120) || null, sections: cleaned, benchmark: null });
  }
  return putDays(input.program, rows, input.replace);
}

/** Undo a paste or copy: new days go away (unless someone logged a score since), replaced days get their old workout back. */
export async function undoDays(undo: DaysUndo): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  let kept = 0;
  if (undo.created?.length) {
    const { data: scored } = await supabase.from("workout_scores").select("workout_id").in("workout_id", undo.created);
    const busy = new Set((scored ?? []).map((s) => s.workout_id as string));
    kept += busy.size;
    const gone = undo.created.filter((id) => !busy.has(id));
    if (gone.length) await supabase.from("workouts").delete().eq("gym_id", ctx.gymId).in("id", gone);
  }
  for (const r of undo.replaced ?? []) {
    await supabase.from("workouts").update({ title: r.title, sections: r.sections, benchmark: r.benchmark, is_published: r.is_published, visible_from: r.visible_from }).eq("gym_id", ctx.gymId).eq("id", r.id);
    if (r.notes !== null) await supabase.from("workout_notes").upsert({ workout_id: r.id, gym_id: ctx.gymId, notes: r.notes });
  }
  refresh();
  return { ok: kept ? `Undone, except ${kept} day${kept === 1 ? "" : "s"} where someone already logged a score.` : "Undone." };
}

/** Delete several days at once. Days with logged scores are left alone (open the day to delete one of those). */
export async function deleteDays(program: string, days: string[]): Promise<R & { deleted?: string[]; kept?: string[] }> {
  const ctx = await requireContext(STAFF);
  const list = (days ?? []).filter((d) => YMD.test(d)).slice(0, 42);
  const supabase = await supabaseServer();
  const { data: have } = await supabase.from("workouts").select("id, day, workout_scores(count)").eq("gym_id", ctx.gymId).eq("program_key", program).in("day", list);
  const kept: string[] = [], ids: string[] = [], deleted: string[] = [];
  for (const w of have ?? []) {
    if (((w.workout_scores as unknown as { count: number }[])?.[0]?.count ?? 0) > 0) kept.push(w.day as string);
    else { ids.push(w.id); deleted.push(w.day as string); }
  }
  if (ids.length) {
    const { error } = await supabase.from("workouts").delete().eq("gym_id", ctx.gymId).in("id", ids);
    if (error) return { error: error.message };
    refresh();
  }
  return { ok: ids.length ? `Deleted ${ids.length} day${ids.length === 1 ? "" : "s"}.` : "Nothing deleted.", deleted, kept };
}
