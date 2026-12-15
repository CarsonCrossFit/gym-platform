"use server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { revalidatePath } from "next/cache";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { workoutPrograms, gymLevels, activeLevels, longLevels, versionsToLevels, type Section } from "@/lib/workouts";
import { addDays } from "@/lib/time";
import { Plan, programmingInstructions, parsePastedPlan, type PlanT } from "@/lib/programming-prompt";

export type ImportResult = { error?: string; ok?: string; created?: string[]; skipped?: string[]; week?: string };

/**
 * Reads a programming PDF (e.g. the weekly affiliate programming) with Claude and saves each day as a DRAFT workout.
 * Nothing is shown to members until a coach posts it. Days that already have a workout are left alone unless "replace" is on.
 */
export async function importProgramming(_: ImportResult | null, fd: FormData): Promise<ImportResult> {
  const ctx = await requireContext(STAFF);
  if (!process.env.ANTHROPIC_API_KEY) return { error: "Importing needs an Anthropic API key. Add ANTHROPIC_API_KEY in Vercel (Settings > Environment Variables), then redeploy." };
  const file = fd.get("pdf");
  if (!(file instanceof File) || !file.size) return { error: "Choose the PDF first." };
  if (file.type && file.type !== "application/pdf") return { error: "That file isn't a PDF." };
  if (file.size > 20 * 1024 * 1024) return { error: "That PDF is over 20 MB. Try exporting a smaller one." };
  const programs = workoutPrograms(ctx.settings.programs);
  const program = programs.find((p) => p.key === fd.get("program_key"))?.key ?? programs[0]?.key;
  const weekStart = String(fd.get("week_start") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return { error: "Pick the Monday of the week this programming is for." };
  const replace = fd.get("replace") === "on";
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");

  const client = new Anthropic();
  const instructions = programmingInstructions(weekStart, gymLevels(ctx.settings.rules));

  let parsed: PlanT | null = null;
  try {
    const res = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 32000,
      output_config: { effort: "low", format: zodOutputFormat(Plan) },
      messages: [{ role: "user", content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data } },
        { type: "text", text: instructions },
      ] }],
    });
    if (res.stop_reason === "refusal") return { error: "Claude couldn't read this file. Try another export of the PDF." };
    if (res.stop_reason === "max_tokens") return { error: "That PDF is too long to read in one go. Try one week at a time." };
    parsed = res.parsed_output;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: "The Anthropic API key isn't working. Check ANTHROPIC_API_KEY in Vercel." };
    if (e instanceof Anthropic.RateLimitError) return { error: "Claude is busy right now. Try again in a minute." };
    if (e instanceof Anthropic.BadRequestError) return { error: `Claude couldn't open that PDF (${e.message.slice(0, 120)}).` };
    if (e instanceof Anthropic.APIError) return { error: `Claude had a problem (${e.status}). Try again.` };
    throw e;
  }
  if (!parsed?.days.length) return { error: "No workouts found in that PDF." };
  return savePlan(ctx, program, weekStart, replace, parsed);
}

/**
 * The free way in: the coach gave the PDF and our prompt to their own Claude chat and pasted the
 * JSON answer here. Same drafts as the upload, no API key.
 */
export async function importPastedProgramming(_: ImportResult | null, fd: FormData): Promise<ImportResult> {
  const ctx = await requireContext(STAFF);
  const programs = workoutPrograms(ctx.settings.programs);
  const program = programs.find((p) => p.key === fd.get("program_key"))?.key ?? programs[0]?.key;
  const weekStart = String(fd.get("week_start") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return { error: "Pick the Monday of the week this programming is for." };
  const r = parsePastedPlan(String(fd.get("pasted") ?? ""));
  if ("error" in r) return { error: r.error };
  return savePlan(ctx, program, weekStart, fd.get("replace") === "on", r.plan);
}

async function savePlan(ctx: Awaited<ReturnType<typeof requireContext>>, program: string, weekStart: string, replace: boolean, parsed: PlanT): Promise<ImportResult> {
  const supabase = await supabaseServer();
  const levels = gymLevels(ctx.settings.rules), top = activeLevels(levels)[0]?.key ?? "rx";
  const partLevels = (s: PlanT["days"][number]["sections"][number]) => {
    const old = s as { scaled?: string; foundations?: string };
    const lv = versionsToLevels(s.versions ?? [], levels, { scaled: old.scaled, foundations: old.foundations });
    return { main: top, levels: lv, ...(lv && longLevels([s.body, ...Object.values(lv)]) ? { stack: true } : {}) };
  };
  const created: string[] = [], skipped: string[] = [];
  for (const d of parsed.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !d.sections.length) continue;
    const { data: existing } = await supabase.from("workouts").select("id").eq("gym_id", ctx.gymId).eq("program_key", program).eq("day", d.date).maybeSingle();
    if (existing && !replace) { skipped.push(d.date); continue; }
    const sections = d.sections.map((s) => ({
      kind: s.kind, title: s.title.trim(), body: s.body.trim(), score: s.score,
      lift: s.score === "load" && s.lift ? s.lift : null, reps: s.score === "load" && s.lift ? Math.min(20, Math.max(1, s.reps || 1)) : null,
      cap_min: s.cap_min > 0 ? s.cap_min : null, scaling: s.scaling.trim() || null, format: (s.format || null) as Section["format"],
      ...partLevels(s),
    }));
    const row = { gym_id: ctx.gymId, program_key: program, day: d.date, title: d.title.trim() || null, sections, benchmark: d.benchmark.trim() || null, is_published: false, visible_from: null, created_by: ctx.userId };
    const { data: saved, error } = await supabase.from("workouts").upsert(row, { onConflict: "gym_id,program_key,day" }).select("id").single();
    if (error || !saved) return { error: error?.message ?? "Couldn't save the workouts." };
    await supabase.from("workout_notes").upsert({ workout_id: saved.id, gym_id: ctx.gymId, notes: d.coach_notes.trim() });
    created.push(d.date);
  }
  revalidatePath("/admin/workouts"); revalidatePath("/coach/workouts");
  return {
    ok: `${created.length} day${created.length === 1 ? "" : "s"} saved as drafts. Check them, then tap "Post this week".${parsed.skipped ? ` Left out: ${parsed.skipped}` : ""}`,
    created, skipped, week: weekStart,
  };
}

/** Post every draft in a week for one program (members then see each day at its usual release time). */
export async function publishWeek(program: string, weekStart: string): Promise<{ error?: string; ok?: string }> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("workouts").update({ is_published: true }).eq("gym_id", ctx.gymId).eq("program_key", program)
    .gte("day", weekStart).lte("day", addDays(weekStart, 6)).eq("is_published", false).select("id");
  if (error) return { error: error.message };
  for (const p of ["/admin/workouts", "/coach/workouts", "/app/workout", "/app"]) revalidatePath(p);
  return { ok: data?.length ? `Posted ${data.length} workout${data.length === 1 ? "" : "s"}.` : "Nothing waiting to post this week." };
}
