import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { planCoversKey, type ProgramLike } from "./event-types";

/** Same rule as booking: no programs ticked on a plan = every class type but no services (PT, Recovery Room...). */
export function planCovers(allowed: string[] | null | undefined, program: string, programs?: ProgramLike[] | null) {
  return planCoversKey(allowed, program, programs);
}

/** Program keys a person's current memberships cover, or null when they have no current membership. */
export async function coveredPrograms(gymId: string, personId: string | null, programs: ProgramLike[]) {
  const all = programs.map((p) => p.key);
  if (!personId) return null;
  const { data } = await supabaseAdmin().from("memberships").select("plans(kind, allowed_programs)")
    .eq("gym_id", gymId).eq("person_id", personId).in("status", ["active", "past_due", "frozen"]);
  const plans = ((data ?? []) as unknown as { plans: { kind: string; allowed_programs: string[] | null } | null }[]).map((m) => m.plans).filter((p) => p && p.kind !== "addon") as { allowed_programs: string[] | null }[];
  if (!plans.length) return null;
  return new Set(all.filter((k) => plans.some((p) => planCovers(p.allowed_programs, k, programs))));
}

/** A line about each common program for the member app (the gym can rename programs; unknown keys get a general line). */
export const PROGRAM_BLURB: Record<string, string> = {
  crossfit: "Coached group classes: strength, gymnastics and conditioning, scaled to you.",
  open_gym: "Time on the floor to train on your own, make up a workout or work on skills.",
  oly: "Snatch and clean & jerk with a coach: technique, positions and getting stronger.",
  bootcamp: "High-energy group workouts, no barbell experience needed.",
  foundations: "Short coached sessions that teach the basics before regular classes.",
  recovery: "Sauna, shower and compression boots to recover between sessions.",
  nutrition: "Coaching and accountability to fuel your training.",
  youth: "Speed, strength and athletic skills for kids and teens.",
  pt: "One-on-one sessions built around your goals.",
};
