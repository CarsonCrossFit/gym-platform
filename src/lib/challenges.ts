import { supabaseServer } from "@/lib/supabase/server";

export type Challenge = {
  id: string; name: string; description: string; starts_on: string; ends_on: string;
  pts_checkin: number; pts_score: number; pts_pr: number; everyone: boolean; is_visible: boolean; show_tv: boolean;
};
export type Standing = { person_id: string; name: string; photo: string | null; checkins: number; scores: number; prs: number; bonus: number; points: number; me: boolean };
export const CH_COLS = "id, name, description, starts_on, ends_on, pts_checkin, pts_score, pts_pr, everyone, is_visible, show_tv";

export async function standings(id: string): Promise<Standing[]> {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("challenge_standings", { p_challenge: id });
  return (data ?? []) as Standing[];
}

/** Challenges running today (gym's local date). */
export async function liveChallenges(gymId: string, today: string, tvOnly = false): Promise<Challenge[]> {
  const supabase = await supabaseServer();
  let q = supabase.from("challenges").select(CH_COLS).eq("gym_id", gymId).eq("is_visible", true).lte("starts_on", today).gte("ends_on", today);
  if (tvOnly) q = q.eq("show_tv", true);
  const { data } = await q.order("ends_on");
  return (data ?? []) as Challenge[];
}

export function pointsRule(c: Challenge) {
  const parts = [c.pts_checkin && `${c.pts_checkin} per class`, c.pts_score && `${c.pts_score} per score logged`, c.pts_pr && `${c.pts_pr} per PR`].filter(Boolean);
  return parts.length ? `Points: ${parts.join(", ")}, plus coach bonus points.` : "Points from coach bonus points.";
}

export function chStatus(c: Challenge, today: string): { label: string; tone: "green" | "gray" | "blue" } {
  if (!c.is_visible) return { label: "Hidden", tone: "gray" };
  if (c.starts_on > today) return { label: "Starts soon", tone: "blue" };
  if (c.ends_on < today) return { label: "Finished", tone: "gray" };
  return { label: "On now", tone: "green" };
}
