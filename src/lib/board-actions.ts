"use server";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import type { Board } from "@/components/workouts/board-list";

/** One part's leaderboard, loaded when a member opens it from Home (RLS decides what they may see). */
export async function loadBoard(workoutId: string, section: number): Promise<Board> {
  await requireContext();
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("workout_leaderboard", { p_workout: workoutId, p_section: section, p_session: null });
  return (data ?? []) as Board;
}
