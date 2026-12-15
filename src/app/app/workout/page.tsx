import { cookies } from "next/headers";
import { WOD_PROGRAM_COOKIE, FOLD_COOKIE } from "@/lib/app-tabs";
import { FoldMemory } from "@/components/workouts/fold-memory";
import Link from "@/components/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Badge, Card } from "@/components/ui";
import { WorkoutView } from "@/components/workouts/workout-view";
import { Leaderboard } from "@/components/workouts/leaderboard";
import { LiveScores, LiveDot } from "@/components/workouts/live-scores";
import { localDate, addDays, fmtYmd, weekStart, DAY_SHORT } from "@/lib/time";
import { workoutPrograms, gymLevels, type Section } from "@/lib/workouts";
import { cn } from "@/lib/utils";
import { ScoreLogger, type Mine } from "./score-logger";
import { ChevronLeft, ChevronRight, Dumbbell, Trophy, Search } from "lucide-react";
import { DayJump } from "./day-jump";

export const metadata = { title: "Workout" };

export default async function WorkoutPage({ searchParams }: { searchParams: Promise<{ day?: string; program?: string; who?: string }> }) {
  const ctx = await requireContext();
  const readAt = new Date().toISOString();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const names = gymLevels(ctx.settings.rules);
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  // members can look back as far as they like and ahead to tomorrow (later workouts aren't out yet); staff can look anywhere
  const staff = ctx.role !== "member";
  // (or further, when the gym has released a later workout early)
  const asked = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today;
  const programs = workoutPrograms(ctx.settings.programs);
  // RLS only returns workouts members are allowed to see (posted + release time passed)
  const COLS = "id, program_key, title, sections, benchmark, is_published";
  const dayRows = (d: string) => supabase.from("workouts").select(COLS).eq("gym_id", ctx.gymId).eq("day", d);
  const weekOf = (d: string) => { const st = weekStart(d); return supabase.from("workouts").select("day").eq("gym_id", ctx.gymId).gte("day", st).lte("day", addDays(st, 6)); };
  // one trip for the usual case: the asked day, its week, the family and how far ahead members can look
  const [{ data: latest }, { family }, first, firstWeek] = await Promise.all([
    // (or further, when the gym has released a later workout early)
    staff ? Promise.resolve({ data: null }) : supabase.from("workouts").select("day").eq("gym_id", ctx.gymId).gt("day", today).order("day", { ascending: false }).limit(1).maybeSingle(),
    myFamily(ctx),
    dayRows(asked),
    weekOf(asked),
  ]);
  const last = staff ? null : [addDays(today, 1), latest?.day as string | undefined].filter(Boolean).sort().at(-1)!;
  const day = last && asked > last ? last : asked;
  const start = weekStart(day);
  const week = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const who = family.find((f) => f.id === sp.who) ?? family[0];
  const [{ data: list }, { data: weekRows }] = day === asked ? [first, firstWeek] : await Promise.all([dayRows(day), weekOf(day)]);
  const hasWorkout = new Set((weekRows ?? []).map((r) => r.day as string));
  const avail = programs.filter((p) => (list ?? []).some((w) => w.program_key === p.key));
  const jar = await cookies();
  const saved = jar.get(WOD_PROGRAM_COOKIE)?.value;
  const foldRaw = jar.get(FOLD_COOKIE)?.value;
  const folded = (foldRaw ?? "").split(",").filter((k) => /^[a-z_]+$/.test(k));
  const program = avail.find((p) => p.key === sp.program) ?? avail.find((p) => p.key === saved) ?? avail[0];
  const w = (list ?? []).find((x) => x.program_key === program?.key);
  const sections = (w?.sections ?? []) as Section[];
  const { data: scores } = w && who ? await supabase.from("workout_scores").select("id, section, display, division, note, is_pr, prev_display").eq("workout_id", w.id).eq("person_id", who.id) : { data: [] };
  const mine = new Map((scores ?? []).map((s) => [s.section as number, s as Mine]));
  const q = (o: Record<string, string>) => `/app/workout?${new URLSearchParams({ day, ...(program ? { program: program.key } : {}), ...(who && !who.isMe ? { who: who.id } : {}), ...o })}`;
  const ws = weekStart(today);
  const weekName = start === ws ? "This week" : start === addDays(ws, 7) ? "Next week" : start === addDays(ws, -7) ? "Last week" : `Week of ${fmtYmd(start, { month: "short", day: "numeric" })}`;
  const dayLabel = day === today ? "Today" : day === addDays(today, 1) ? "Tomorrow" : day === addDays(today, -1) ? "Yesterday" : fmtYmd(day);

  return (
    <div className="space-y-4">
      {/* one header: the day name opens a date picker; the strip below picks a day, its arrows jump a week */}
      <div className="space-y-2" data-testid="week-strip">
        <div className="flex items-center gap-2">
          <DayJump day={day} max={last ?? undefined} href={q({ day: "__DAY__" })} label={dayLabel}
            sub={day === today || day === addDays(today, 1) || day === addDays(today, -1) ? fmtYmd(day, { weekday: "short", month: "short", day: "numeric" }) : undefined} />
          <span className="ml-auto text-xs text-muted whitespace-nowrap">{weekName}</span>
          {day !== today && <Link href={q({ day: today })} className="inline-flex h-9 shrink-0 items-center rounded-full border border-line bg-surface px-3 text-sm font-medium">Today</Link>}
          <Link href="/app/workout/search" aria-label="Search past workouts" title="When did we last do...?" data-testid="open-workout-search"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-muted -my-1"><Search size={18} /></Link>
        </div>
        <div className="flex items-stretch gap-1">
          <Link href={q({ day: addDays(day, -7) })} aria-label="Week before" className="grid w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-black/5"><ChevronLeft size={20} /></Link>
          <div className="grid flex-1 grid-cols-7 gap-1">
            {week.map((d, i) => {
              const off = !!last && d > last;
              const on = d === day;
              return (
                <Link key={d} href={q({ day: d })} data-day={d} aria-current={on ? "date" : undefined} aria-disabled={off || undefined} tabIndex={off ? -1 : undefined}
                  className={cn("flex min-h-12 flex-col items-center justify-center rounded-xl text-xs", on ? "bg-ink text-white" : "bg-surface border border-line",
                    d === today && !on && "border-brand", off && "pointer-events-none opacity-40")}>
                  <span className={cn("leading-none", on ? "text-white/80" : "text-muted")}>{DAY_SHORT[i].slice(0, 1)}</span>
                  <span className="mt-0.5 text-base font-semibold leading-none tabular-nums">{Number(d.slice(8))}</span>
                  <span className={cn("mt-1 h-1 w-1 rounded-full", hasWorkout.has(d) ? (on ? "bg-white" : "bg-brand") : "bg-transparent")} aria-hidden />
                  {hasWorkout.has(d) && <span className="sr-only">has a workout</span>}
                </Link>
              );
            })}
          </div>
          <Link href={q({ day: last && addDays(day, 7) > last ? last : addDays(day, 7) })} aria-label="Week after"
            className={cn("grid w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-black/5", last && week[6] >= last && "pointer-events-none opacity-30")}><ChevronRight size={20} /></Link>
        </div>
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
          <p className="font-semibold mt-2">{day === addDays(today, 1) ? "Tomorrow's workout isn't posted yet" : day > today ? "Nothing posted for this day yet" : "No workout posted"}</p>
          <p className="text-sm text-muted mt-1">{day > today ? `Workouts go up the evening before.` : "Check another day."}</p>
        </Card>
      ) : (
        <>
          {staff && !w.is_published && <Badge tone="yellow">Draft: members can&apos;t see it yet</Badge>}
          {(w.title || w.benchmark) && (
            <div className="flex items-center gap-2"><h2 className="text-lg font-bold">{w.title}</h2>{w.benchmark && <Badge tone="violet"><Trophy size={12} />Benchmark: {w.benchmark}</Badge>}</div>
          )}
          <FoldMemory initial={folded} />
          {foldRaw === undefined && sections.length > 2 && <p className="text-xs text-muted" data-fold-tip>Tip: tap a part&apos;s heading to fold it away. The app remembers, so a folded warm-up stays folded every day.</p>}
          <WorkoutView sections={sections} names={names} fold={{ closed: folded }}>
            {(s, i) => s.score === "none" || !who ? null : (
              <div className="mt-3 pt-3 border-t border-line space-y-3">
                <ScoreLogger key={`${w.id}:${i}:${who.id}`} workoutId={w.id} section={i} score={s.score} personId={who.id} mine={mine.get(i) ?? null} canLog={day <= today} who={who.isMe ? null : who.first_name} names={names} />
                <details className="group" open={!!mine.get(i)}>
                  <summary className="text-sm font-semibold cursor-pointer select-none">Leaderboard <LiveDot className="ml-1" /></summary>
                  <div data-live-board><Leaderboard workoutId={w.id} section={i} social names={names} levels={s.score !== "load"} /></div>
                </details>
              </div>
            )}
          </WorkoutView>
          {who && <LiveScores workoutIds={[w.id]} every={5000} watch="[data-live-board]" since={readAt} />}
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
