import "server-only";
import { supabaseAdmin } from "./supabase/server";

/** Where a class type or service is used. Anything in use can be turned off but not removed. */
export async function programUsage(gymId: string, key: string) {
  const db = supabaseAdmin();
  const c = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const [classes, sessions, workouts, plans, appts] = await Promise.all([
    c(db.from("class_templates").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("program_key", key)),
    c(db.from("class_sessions").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("program_key", key)),
    c(db.from("workouts").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("program_key", key)),
    c(db.from("plans").select("id", { count: "exact", head: true }).eq("gym_id", gymId).contains("allowed_programs", [key])),
    c(db.from("resources").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("plan_key", key)),
  ]);
  return { classes, sessions, workouts, plans, appts, total: classes + sessions + workouts + plans + appts };
}


/** Usage for every key at once (Settings page): how many weekly classes, workouts and plans use each. */
export async function usageByKey(gymId: string) {
  const db = supabaseAdmin();
  const [{ data: t }, { data: w }, { data: pl }, { data: r }] = await Promise.all([
    db.from("class_templates").select("program_key").eq("gym_id", gymId).eq("is_active", true),
    db.from("workouts").select("program_key").eq("gym_id", gymId),
    db.from("plans").select("allowed_programs").eq("gym_id", gymId).eq("is_active", true),
    db.from("resources").select("plan_key").eq("gym_id", gymId),
  ]);
  const m = new Map<string, { classes: number; workouts: number; plans: number; appts: number }>();
  const get = (k: string) => { if (!m.has(k)) m.set(k, { classes: 0, workouts: 0, plans: 0, appts: 0 }); return m.get(k)!; };
  for (const x of t ?? []) get(x.program_key).classes++;
  for (const x of w ?? []) get(x.program_key).workouts++;
  for (const x of pl ?? []) for (const k of (x.allowed_programs ?? []) as string[]) get(k).plans++;
  for (const x of r ?? []) if (x.plan_key) get(x.plan_key).appts++;
  return Object.fromEntries(m);
}
