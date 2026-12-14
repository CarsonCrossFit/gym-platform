"use server";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { LIFTS, liftLabel } from "@/lib/workouts";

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
