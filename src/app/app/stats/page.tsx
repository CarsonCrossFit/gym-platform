import Link from "@/components/link";
import { requireContext } from "@/lib/context";
import { gymLevels, topLevel, activeLevels } from "@/lib/workouts";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Card } from "@/components/ui";
import { localDate, addDays } from "@/lib/time";
import { weekStreak, longestWeekStreak, calendarGrid, rxRate } from "@/lib/stats";
import { WorkoutCalendar } from "@/components/stats/workout-calendar";
import { PrChart } from "@/components/stats/pr-chart";
import { WellnessForm } from "./wellness-form";
import { cn } from "@/lib/utils";
import { Flame, Trophy, Dumbbell, CalendarCheck } from "lucide-react";

export const metadata = { title: "My stats" };

/** Member: streak, workout calendar, Rx rate, PR progress and today's "how are you feeling" check-in. */
export default async function StatsPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const { family } = await myFamily(ctx);
  const who = family.find((f) => f.id === sp.who) ?? family[0];
  if (!who) return <Card className="p-6 text-center text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</Card>;
  const supabase = await supabaseServer();
  const since = addDays(today, -400);
  const [{ data: ci }, { data: sc }, { data: lifts }, { data: well }] = await Promise.all([
    supabase.from("check_ins").select("checked_in_at").eq("person_id", who.id).gte("checked_in_at", `${since}T00:00:00Z`).limit(2000),
    supabase.from("workout_scores").select("division, is_pr, created_at").eq("person_id", who.id).gte("created_at", `${addDays(today, -90)}T00:00:00Z`),
    supabase.from("lift_logs").select("lift, reps, weight_lb, on_date, is_pr").eq("person_id", who.id).order("on_date").limit(1000),
    supabase.from("wellness_checkins").select("energy, sleep, soreness, note, pain").eq("person_id", who.id).eq("on_date", today).maybeSingle(),
  ]);
  const counts = new Map<string, number>();
  for (const c of ci ?? []) { const d = localDate(c.checked_in_at, tz); counts.set(d, (counts.get(d) ?? 0) + 1); }
  const days = new Set(counts.keys());
  const streak = weekStreak(days, today), longest = longestWeekStreak(days);
  const month = today.slice(0, 7);
  const thisMonth = [...counts.entries()].filter(([d]) => d.startsWith(month)).reduce((a, [, n]) => a + n, 0);
  const levels = gymLevels(ctx.settings.rules), top = topLevel(levels), oneLevel = activeLevels(levels).length < 2;
  const rx = rxRate((sc ?? []).map((s) => s.division), top.key);
  const prs90 = (sc ?? []).filter((s) => s.is_pr).length + (lifts ?? []).filter((l) => l.is_pr && l.on_date >= addDays(today, -90)).length;
  const tile = "rounded-2xl border border-line bg-surface p-4";
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black tracking-tight">My stats</h1>
      {family.length > 1 && (
        <div className="flex items-center gap-2 text-sm">
          {family.map((f) => <Link key={f.id} href={`/app/stats?who=${f.id}`} className={cn("h-8 px-3 inline-flex items-center rounded-full border", f.id === who.id ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>{f.isMe ? "Me" : f.first_name}</Link>)}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3" data-testid="stat-tiles">
        <div className={tile}><div className="text-xs text-muted inline-flex items-center gap-1"><Flame size={14} />Week streak</div><div className="text-3xl font-black tabular-nums" data-stat="streak">{streak}</div><div className="text-xs text-muted">Best: {longest} week{longest === 1 ? "" : "s"}</div></div>
        <div className={tile}><div className="text-xs text-muted inline-flex items-center gap-1"><CalendarCheck size={14} />Classes this month</div><div className="text-3xl font-black tabular-nums" data-stat="month">{thisMonth}</div></div>
        {oneLevel
          ? <div className={tile}><div className="text-xs text-muted inline-flex items-center gap-1"><Dumbbell size={14} />Scores (90 days)</div><div className="text-3xl font-black tabular-nums" data-stat="rx">{(sc ?? []).length}</div><div className="text-xs text-muted">logged</div></div>
          : <div className={tile}><div className="text-xs text-muted inline-flex items-center gap-1"><Dumbbell size={14} />{top.name} rate (90 days)</div><div className="text-3xl font-black tabular-nums" data-stat="rx">{rx === null ? "–" : `${rx}%`}</div><div className="text-xs text-muted">{(sc ?? []).length} score{(sc ?? []).length === 1 ? "" : "s"} logged</div></div>}
        <div className={tile}><div className="text-xs text-muted inline-flex items-center gap-1"><Trophy size={14} />PRs (90 days)</div><div className="text-3xl font-black tabular-nums" data-stat="prs">{prs90}</div></div>
      </div>
      {who.isMe && (
        <Card className="p-4"><h2 className="font-semibold mb-1">How are you feeling today?</h2><p className="text-sm text-muted mb-3">Takes 5 seconds. Your coach sees it before class.</p>
          <WellnessForm personId={who.id} today={today} initial={well ? { energy: well.energy, sleep: well.sleep, soreness: well.soreness, note: well.note ?? "", pain: well.pain ?? [] } : null} />
        </Card>
      )}
      <Card className="p-4"><h2 className="font-semibold mb-3">Classes, last 16 weeks</h2><WorkoutCalendar grid={calendarGrid(counts, today, 16)} /></Card>
      <Card className="p-4"><h2 className="font-semibold mb-3">PR progress</h2><PrChart logs={(lifts ?? []).map((l) => ({ ...l, weight_lb: Number(l.weight_lb) }))} /></Card>
    </div>
  );
}
