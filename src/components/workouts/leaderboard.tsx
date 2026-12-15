import { supabaseServer } from "@/lib/supabase/server";
import { BoardList, type Board } from "./board-list";
import type { Level } from "@/lib/workouts";
export { BoardList, shortScore, type Board, type BoardComment } from "./board-list";

export async function getBoard(workoutId: string, section: number, sessionId?: string | null) {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("workout_leaderboard", { p_workout: workoutId, p_section: section, p_session: sessionId ?? null });
  return (data ?? []) as Board;
}


/** Ranked scores, grouped by the gym's levels in order (top first). First name + last initial only. */
export async function Leaderboard({ workoutId, section, sessionId, big, social, names, levels = true }: { workoutId: string; section: number; sessionId?: string | null; big?: boolean; social?: boolean; names?: Level[]; levels?: boolean }) {
  const rows = await getBoard(workoutId, section, sessionId);
  return <BoardList rows={rows} big={big} social={social} names={names} levels={levels} />;
}

