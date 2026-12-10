import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Badge, Card } from "@/components/ui";
import { WorkoutView } from "@/components/workouts/workout-view";
import { Leaderboard } from "@/components/workouts/leaderboard";
import { localDate, addDays, fmtYmd } from "@/lib/time";
import { workoutPrograms, levelNames, type Section } from "@/lib/workouts";
import { cn } from "@/lib/utils";
import { ScoreLogger, type Mine } from "./score-logger";
import { ChevronLeft, ChevronRight, Dumbbell, Trophy } from "lucide-react";

export const metadata = { title: "Workout" };

export default async function WorkoutPage({ searchParams }: { searchParams: Promise<{ day?: string; program?: string; who?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const names = levelNames(ctx.settings.rules);
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today;
  const { family } = await myFamily(ctx);
  const who = family.find((f) => f.id === sp.who) ?? family[0];
  const programs = workoutPrograms(ctx.settings.programs);
  // RLS only returns workouts members are allowed to see (posted + release time passed)
  const { data: list } = await supabase.from("workouts").select("id, program_key, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("day", day);
  const avail = programs.filter((p) => (list ?? []).some((w) => w.program_key === p.key));
  const program = avail.find((p) => p.key === sp.program) ?? avail[0];
  const w = (list ?? []).find((x) => x.program_key === program?.key);
  const sections = (w?.sections ?? []) as Section[];
  const { data: scores } = w && who ? await supabase.from("workout_scores").select("id, section, display, division, note, is_pr, prev_display").eq("workout_id", w.id).eq("person_id", who.id) : { data: [] };
  const mine = new Map((scores ?? []).map((s) => [s.section as number, s as Mine]));
  const q = (o: Record<string, string>) => `/app/workout?${new URLSearchParams({ day, ...(program ? { program: program.key } : {}), ...(who && !who.isMe ? { who: who.id } : {}), ...o })}`;
  const dayLabel = day === today ? "Today" : day === addDays(today, 1) ? "Tomorrow" : day === addDays(today, -1) ? "Yesterday" : fmtYmd(day);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href={q({ day: addDays(day, -1) })} aria-label="Day before" className="h-10 w-10 grid place-items-center rounded-lg border border-line bg-surface"><ChevronLeft size={18} /></Link>
        <h1 className="text-2xl font-black tracking-tight flex-1 text-center">{dayLabel}</h1>
        <Link href={q({ day: addDays(day, 1) })} aria-label="Day after" className={cn("h-10 w-10 grid place-items-center rounded-lg border border-line bg-surface", day >= addDays(today, 1) && "pointer-events-none opacity-40")}><ChevronRight size={18} /></Link>
      </div>
      {avail.length > 1 && (
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4">
          {avail.map((p) => <Link key={p.key} href={q({ program: p.key })} className={cn("h-9 px-3 shrink-0 inline-flex items-center rounded-full text-sm font-medium border", p.key === program?.key ? "bg-ink text-white border-ink" : "bg-surface border-line")}>{p.name}</Link>)}
        </div>
      )}
      {family.length > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted">Logging for</span>
          {family.map((f) => <Link key={f.id} href={q({ who: f.id })} className={cn("h-8 px-3 inline-flex items-center rounded-full border", f.id === who?.id ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>{f.isMe ? "Me" : f.first_name}</Link>)}
        </div>
      )}
      {!w ? (
        <Card className="p-6 text-center">
          <Dumbbell className="mx-auto text-muted" />
          <p className="font-semibold mt-2">{day > today ? "Tomorrow's workout isn't posted yet" : "No workout posted"}</p>
          <p className="text-sm text-muted mt-1">{day > today ? `Workouts go up the evening before.` : "Check another day."}</p>
        </Card>
      ) : (
        <>
          {(w.title || w.benchmark) && (
            <div className="flex items-center gap-2"><h2 className="text-lg font-bold">{w.title}</h2>{w.benchmark && <Badge tone="violet"><Trophy size={12} />Benchmark: {w.benchmark}</Badge>}</div>
          )}
          <WorkoutView sections={sections} names={names}>
            {(s, i) => s.score === "none" || !who ? null : (
              <div className="mt-3 pt-3 border-t border-line space-y-3">
                <ScoreLogger workoutId={w.id} section={i} score={s.score} personId={who.id} mine={mine.get(i) ?? null} canLog={day <= today} who={who.isMe ? null : who.first_name} names={names} />
                <details className="group" open={!!mine.get(i)}>
                  <summary className="text-sm font-semibold cursor-pointer select-none">Leaderboard</summary>
                  <div className="mt-2"><Leaderboard workoutId={w.id} section={i} social names={names} /></div>
                </details>
              </div>
            )}
          </WorkoutView>
        </>
      )}
      <Link href="/app/lifts" className="block">
        <Card className="p-4 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-ink text-white"><Trophy size={20} /></div>
          <div className="flex-1"><p className="font-semibold">Lifts & PRs</p><p className="text-sm text-muted">Your bests, % calculator, benchmarks{ctx.settings.contact.lift_check_url ? ", Lift Check" : ""}</p></div>
          <ChevronRight className="text-muted" />
        </Card>
      </Link>
    </div>
  );
}
