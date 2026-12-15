import Link from "@/components/link";
import type { GymContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Badge, ButtonLink, Card } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { localDate, addDays, weekStart, fmtYmd } from "@/lib/time";
import { workoutPrograms, sectionLabel, gymLevels, type Section } from "@/lib/workouts";
import { cn } from "@/lib/utils";
import { WorkoutView } from "./workout-view";
import { WorkoutEditor, type EditorHistory } from "./workout-editor";
import { movesIn, modalities } from "@/lib/workout-smart";
import { Leaderboard } from "./leaderboard";
import { LiveScores, LiveDot } from "./live-scores";
import { ImportCard, PublishWeekButton } from "./import-card";
import { WorkoutCalendar, type CalWorkout } from "./workout-calendar";
import { ChevronLeft, ChevronRight, Tv, Megaphone, Trophy, CalendarDays, Rows3 } from "lucide-react";
import type { Template } from "@/lib/workout-actions";

const ymd = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

const nextMonth = (ym: string) => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const prevMonth = (ym: string) => { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

/**
 * One program's workouts for coaches and admins: a month calendar (default) to see, copy and paste days,
 * or the week view with more of each day on screen.
 */
export async function WorkoutWeek({ ctx, base, sp }: { ctx: GymContext; base: string; sp: { program?: string; week?: string; month?: string; view?: string; d?: string } }) {
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const programs = workoutPrograms(ctx.settings.programs);
  const prog = programs.find((p) => p.key === sp.program) ?? programs[0];
  const program = prog?.key ?? "crossfit";
  const view = sp.view === "week" || (sp.week && sp.view !== "month") ? "week" : "month";
  const focus = ymd(sp.d) ?? ymd(sp.week) ?? today;
  const ym = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : focus.slice(0, 7);
  const toggle = (
    <div className="inline-flex rounded-full bg-subtle p-0.5" role="group" aria-label="View">
      <Link href={`${base}?program=${program}&month=${view === "week" ? weekStart(focus).slice(0, 7) : ym}${view === "week" ? `&d=${weekStart(focus)}` : ""}`} aria-current={view === "month" ? "page" : undefined} data-view="month"
        className={cn("h-8 px-3 inline-flex items-center gap-1.5 rounded-full text-sm font-medium", view === "month" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}><CalendarDays size={15} />Month</Link>
      <Link href={`${base}?program=${program}&view=week&week=${weekStart(view === "month" ? (ymd(sp.d) ?? (today.startsWith(ym) ? today : `${ym}-01`)) : focus)}`} aria-current={view === "week" ? "page" : undefined} data-view="week"
        className={cn("h-8 px-3 inline-flex items-center gap-1.5 rounded-full text-sm font-medium", view === "week" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}><Rows3 size={15} />Week</Link>
    </div>
  );
  const topRow = (here: (p: string) => string) => (
    <>
      <div className="flex flex-wrap gap-2">
        {programs.map((p) => (
          <Link key={p.key} href={here(p.key)}
            className={cn("h-9 px-3 inline-flex items-center rounded-full text-sm font-medium border", p.key === program ? "bg-ink text-white border-ink" : "bg-surface border-line hover:bg-bg")}>{p.name}</Link>
        ))}
        <ButtonLink href={`${base}/challenges`} variant="ghost" size="sm" className="ml-auto h-9"><Trophy size={16} />Challenges</ButtonLink>
        <ButtonLink href={`${base}/announcements`} variant="ghost" size="sm" className="h-9"><Megaphone size={16} />Announcements</ButtonLink>
        <ButtonLink href={`/tv?program=${program}`} target="_blank" variant="ghost" size="sm" className="h-9"><Tv size={16} />TV mode</ButtonLink>
      </div>
      <ImportCard programs={programs} program={program} nextMonday={addDays(weekStart(today), 7)} keyReady={!!process.env.ANTHROPIC_API_KEY} names={gymLevels(ctx.settings.rules)} />
    </>
  );

  if (view === "month") {
    const gridStart = weekStart(`${ym}-01`);
    const gridEnd = addDays(weekStart(addDays(`${nextMonth(ym)}-01`, -1)), 6);
    const weeks = Math.round((Date.parse(`${gridEnd}T12:00:00Z`) - Date.parse(`${gridStart}T12:00:00Z`)) / 86400000 + 1) / 7;
    const { data } = await supabase.from("workouts").select("id, day, title, sections, benchmark, is_published, workout_scores(count)")
      .eq("gym_id", ctx.gymId).eq("program_key", program).gte("day", gridStart).lte("day", gridEnd);
    const items: CalWorkout[] = (data ?? []).map((w) => ({
      id: w.id as string, day: w.day as string, title: (w.title as string) ?? null, sections: (w.sections ?? []) as Section[], benchmark: (w.benchmark as string) ?? null,
      draft: !w.is_published, scores: (w.workout_scores as unknown as { count: number }[])?.[0]?.count ?? 0,
    }));
    const m = (x: string) => `${base}?program=${program}&month=${x}`;
    return (
      <div className="space-y-4">
        {topRow((p) => `${base}?program=${p}&month=${ym}`)}
        <div className="flex flex-wrap items-center gap-2">
          <ButtonLink href={m(prevMonth(ym))} variant="outline" size="sm" aria-label="Last month" data-testid="cal-prev"><ChevronLeft size={16} /></ButtonLink>
          <h2 className="font-semibold text-lg min-w-36 text-center" data-testid="cal-month">{fmtYmd(`${ym}-01`, { month: "long", year: "numeric" })}</h2>
          <ButtonLink href={m(nextMonth(ym))} variant="outline" size="sm" aria-label="Next month" data-testid="cal-next"><ChevronRight size={16} /></ButtonLink>
          {!today.startsWith(ym) && <Link href={`${m(today.slice(0, 7))}&d=${today}`} className="text-sm text-muted hover:underline">Today</Link>}
          <span className="ml-auto">{toggle}</span>
        </div>
        <WorkoutCalendar key={`${program}:${ym}`} base={base} program={program} programName={prog?.name ?? program} today={today} month={ym} gridStart={gridStart} weeks={weeks}
          items={items} names={gymLevels(ctx.settings.rules)} initialDay={ymd(sp.d)} />
      </div>
    );
  }

  const start = weekStart(focus);
  const end = addDays(start, 6);
  const { data } = await supabase.from("workouts").select("id, day, title, sections, benchmark, is_published, workout_scores(count)")
    .eq("gym_id", ctx.gymId).eq("program_key", program).gte("day", start).lte("day", end);
  const items: CalWorkout[] = (data ?? []).map((w) => ({
    id: w.id as string, day: w.day as string, title: (w.title as string) ?? null, sections: (w.sections ?? []) as Section[], benchmark: (w.benchmark as string) ?? null,
    draft: !w.is_published, scores: (w.workout_scores as unknown as { count: number }[])?.[0]?.count ?? 0,
  }));
  const q = (o: Record<string, string>) => `${base}?${new URLSearchParams({ program, view: "week", week: start, ...o })}`;
  return (
    <div className="space-y-4">
      {topRow((p) => `${base}?program=${p}&view=week&week=${start}`)}
      <div className="flex flex-wrap items-center gap-2">
        <ButtonLink href={q({ week: addDays(start, -7) })} variant="outline" size="sm" aria-label="Last week" data-testid="week-prev"><ChevronLeft size={16} /></ButtonLink>
        <h2 className="font-semibold text-lg min-w-36 text-center" data-testid="week-title">{fmtYmd(start, { month: "short", day: "numeric" })} – {fmtYmd(end, { month: "short", day: "numeric" })}</h2>
        <ButtonLink href={q({ week: addDays(start, 7) })} variant="outline" size="sm" aria-label="Next week" data-testid="week-next"><ChevronRight size={16} /></ButtonLink>
        {start !== weekStart(today) && <Link href={q({ week: weekStart(today) })} className="text-sm text-muted hover:underline">This week</Link>}
        <span className="ml-auto inline-flex flex-wrap items-center gap-2"><PublishWeekButton program={program} weekStart={start} drafts={items.filter((w) => w.draft).length} />{toggle}</span>
      </div>
      <WorkoutCalendar key={`${program}:w${start}`} layout="week" base={base} program={program} programName={prog?.name ?? program} today={today} month={start.slice(0, 7)} gridStart={start} weeks={1}
        items={items} names={gymLevels(ctx.settings.rules)} initialDay={ymd(sp.d) ?? (today >= start && today <= end ? today : null)} />
    </div>
  );
}

/** One day's workout: editor + preview for staff. */
export async function WorkoutDay({ ctx, base, day, sp }: { ctx: GymContext; base: string; day: string; sp: { program?: string; edit?: string } }) {
  const readAt = new Date().toISOString();
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const programs = workoutPrograms(ctx.settings.programs);
  const program = programs.find((p) => p.key === sp.program) ?? programs[0];
  const { data: w } = await supabase.from("workouts").select("*").eq("gym_id", ctx.gymId).eq("program_key", program.key).eq("day", day).maybeSingle();
  const { data: n } = w ? await supabase.from("workout_notes").select("notes").eq("workout_id", w.id).maybeSingle() : { data: null };
  const { data: tpls } = !w || sp.edit ? await supabase.from("workout_templates").select("id, kind, name, data").eq("gym_id", ctx.gymId).order("name") : { data: null };
  const label = `${program.name} · ${fmtYmd(day)}`;
  const back = `${base}?program=${program.key}&month=${day.slice(0, 7)}&d=${day}`;
  const releaseHour = Number(ctx.settings.rules.workout_release_hour ?? 18);
  const localIso = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    return `${localDate(d, tz)}T${d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}`;
  };
  if (!w || sp.edit) {
    // ~8 weeks back and 2 ahead of this program, for "last programmed" hints and the week balance strip
    const { data: hist } = await supabase.from("workouts").select("day, sections").eq("gym_id", ctx.gymId).eq("program_key", program.key)
      .gte("day", addDays(day, -56)).lte("day", addDays(day, 14)).neq("day", day);
    const history: EditorHistory = (hist ?? []).map((h) => ({
      day: h.day as string,
      parts: ((h.sections ?? []) as Section[]).map((s) => ({ kind: s.kind, moves: movesIn(`${s.title ?? ""}\n${s.body ?? ""}`), mods: modalities(s.body ?? ""), lift: s.lift ?? null })),
    }));
    return (
      <>
        <SetCrumb id={day} label={label} />
        <h1 className="text-xl font-bold mb-4">{w ? "Edit" : "New"} workout: {label}</h1>
        <WorkoutEditor history={history} programs={programs.map((p) => ({ key: p.key, name: p.name }))} names={gymLevels(ctx.settings.rules)} back={back} releaseHour={releaseHour} nextDay={addDays(day, 1)} templates={(tpls ?? []) as Template[]} w={{
          id: w?.id ?? null, program_key: program.key, day, title: w?.title ?? "", sections: (w?.sections as Section[]) ?? [], benchmark: w?.benchmark ?? "",
          notes: n?.notes ?? "", is_published: w?.is_published ?? true, visible_from: localIso(w?.visible_from ?? null),
        }} />
      </>
    );
  }
  const sections = w.sections as Section[];
  const scored = sections.map((s, i) => ({ s, i })).filter((x) => x.s.score !== "none");
  return (
    <>
      <SetCrumb id={day} label={label} />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="text-xl font-bold mr-auto">{w.title || label}</h1>
        {!w.is_published && <Badge tone="yellow">Draft: members can&apos;t see it</Badge>}
        <ButtonLink href={`${base}/${day}?program=${program.key}&edit=1`}>Edit</ButtonLink>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] items-start">
        <WorkoutView sections={sections} notes={n?.notes} names={gymLevels(ctx.settings.rules)} />
        <div className="space-y-4">
          {scored.map(({ s, i }) => (
            <Card key={i} className="p-4">
              <h2 className="font-semibold mb-2 flex items-center gap-2">Scores: {sectionLabel(s)}<LiveDot className="ml-auto text-xs" /></h2>
              <div data-live-board><Leaderboard workoutId={w.id} section={i} social names={gymLevels(ctx.settings.rules)} levels={s.score !== "load"} /></div>
            </Card>
          ))}
          {scored.length > 0 && <LiveScores workoutIds={[w.id]} every={4000} watch="[data-live-board]" since={readAt} />}
        </div>
      </div>
    </>
  );
}
