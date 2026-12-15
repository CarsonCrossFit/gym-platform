import { NextResponse } from "next/server";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "cache-control": "no-store" };

/**
 * A tiny fingerprint of a workout's scores (how many, and when the newest change was) so leaderboards can poll
 * every few seconds and only reload when something actually changed. Only for workouts the signed-in person can
 * see (row security on workouts decides); members can't read other people's score rows directly (the leaderboard
 * shows them through its own function), so the count itself is read with the server key. No names or scores leave.
 */
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("w") ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 10);
  if (!ids.length) return NextResponse.json({ s: "" }, { headers: NO_STORE });
  const supabase = await supabaseServer();
  const { data: ok } = await supabase.from("workouts").select("id").in("id", ids);
  const mine = (ok ?? []).map((w) => w.id as string);
  if (!mine.length) return NextResponse.json({ s: "" }, { headers: NO_STORE });
  const admin = supabaseAdmin();
  const [a, b] = await Promise.all([
    admin.from("workout_scores").select("updated_at", { count: "exact" }).in("workout_id", mine).order("updated_at", { ascending: false }).limit(1),
    admin.from("workout_score_skips").select("created_at", { count: "exact" }).in("workout_id", mine).order("created_at", { ascending: false }).limit(1),
  ]);
  const s = [a.count ?? 0, a.data?.[0]?.updated_at ?? "", b.count ?? 0, b.data?.[0]?.created_at ?? ""].join("|");
  return NextResponse.json({ s }, { headers: NO_STORE });
}
