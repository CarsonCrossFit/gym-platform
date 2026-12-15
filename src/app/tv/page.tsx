import { Suspense } from "react";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle } from "@/components/theme";
import { WorkoutView } from "@/components/workouts/workout-view";
import { Leaderboard } from "@/components/workouts/leaderboard";
import { AutoRefresh } from "./auto-refresh";
import { LiveScores, LiveDot } from "@/components/workouts/live-scores";
import { TvControls, TvClock } from "./tv-controls";
import { TvBoard, type TvCard } from "./tv-board";
import { localDate, fmtYmd } from "@/lib/time";
import { workoutPrograms, sectionLabel, levelNames, type Section } from "@/lib/workouts";
import { liveAnnouncements } from "@/lib/announcements";
import { liveChallenges, standings } from "@/lib/challenges";
import { StandingsList } from "@/components/challenges/standings";
import { Megaphone } from "lucide-react";

export const metadata = { title: "TV" };

const DARK = { "--bg": "#0b0b0c", "--surface": "#17171a", "--ink": "#f4f4f5", "--muted": "#a1a1aa", "--line": "#2c2c33", colorScheme: "dark" } as React.CSSProperties;

/**
 * Full-screen whiteboard for the gym TV. Each workout part, the leaderboard and announcements are cards that can be
 * dragged, resized and have their text made bigger or smaller; text fits itself to each card because every day's workout
 * is a different length. Program, day, shown parts and dark mode live in the link; card layout is saved on the TV.
 */
export default async function TvPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireContext(STAFF);
  const readAt = new Date().toISOString();
  const sp = await searchParams;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today;
  const programs = workoutPrograms(ctx.settings.programs);
  const program = programs.find((p) => p.key === sp.program) ?? programs[0];
  const zoom = Math.min(250, Math.max(50, Math.round(Number(sp.z) || 100)));
  const dark = sp.dark === "1", clock = sp.clock !== "0", boardOn = sp.lb !== "0", annOn = sp.ann !== "0", chOn = sp.ch !== "0";
  const supabase = await supabaseServer();
  const [{ data: w }, anns, chals] = await Promise.all([
    supabase.from("workouts").select("id, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("program_key", program?.key ?? "").eq("day", day).maybeSingle(),
    liveAnnouncements(ctx.gymId, today, "tv"),
    liveChallenges(ctx.gymId, today, true),
  ]);
  const ch = chals[0] ?? null;
  const chRows = ch && chOn ? await standings(ch.id) : [];
  const sections = (w?.sections ?? []) as Section[];
  const hideParam = sp.hide;
  const hidden = hideParam === undefined ? sections.map((s, i) => (s.tv === false ? i : -1)).filter((i) => i >= 0)
    : hideParam === "none" ? [] : hideParam.split(",").map(Number).filter(Number.isInteger);
  const shown = sections.map((_, i) => i).filter((i) => !hidden.includes(i));
  const scored = sections.map((s, i) => ({ s, i })).filter((x) => x.s.score !== "none" && shown.includes(x.i));
  const main = scored.find((x) => x.s.kind === "wod") ?? scored[scored.length - 1];

  // A part's card key stays the same from day to day (its kind and which one of that kind), so the TV keeps its layout.
  const seen: Record<string, number> = {};
  const keys = sections.map((s) => { seen[s.kind] = (seen[s.kind] ?? 0) + 1; return `${s.kind}#${seen[s.kind]}`; });
  const cards: TvCard[] = shown.map((i) => ({ key: keys[i], kind: "part", label: sectionLabel(sections[i]), node: <WorkoutView sections={sections} only={[i]} big bare names={levelNames(ctx.settings.rules)} /> }));
  if (w && boardOn && main) cards.push({ key: "lb", kind: "board", label: "Leaderboard", node: (
    <div><h2 className="text-[1em] font-bold mb-[0.3em] flex items-center gap-[0.5em]">Leaderboard · {sectionLabel(main.s)}<LiveDot className="ml-auto" /></h2><Leaderboard workoutId={w.id} section={main.i} big names={levelNames(ctx.settings.rules)} levels={main.s.score !== "load"} /></div>
  ) });
  if (annOn && anns.length) cards.push({ key: "ann", kind: "ann", label: "Announcements", node: (
    <div data-testid="tv-announcements">
      <h2 className="text-[1.3em] font-bold mb-[0.4em] inline-flex items-center gap-[0.3em]"><Megaphone className="size-[1em] text-brand-strong" />Announcements</h2>
      <ul className="space-y-[0.7em]">
        {anns.map((a) => (
          <li key={a.id}>
            <div className="text-[1.15em] font-semibold leading-snug">{a.title}</div>
            {a.body && <p className="text-muted whitespace-pre-line leading-snug">{a.body}</p>}
          </li>
        ))}
      </ul>
    </div>
  ) });

  if (ch && chOn) cards.push({ key: "ch", kind: "ann", label: "Challenge", node: (
    <div data-testid="tv-challenge">
      <h2 className="text-[1.1em] font-bold mb-[0.3em]">🏆 {ch.name}</h2>
      <StandingsList rows={chRows} limit={5} big />
    </div>
  ) });

  return (
    <div className="h-dvh overflow-hidden bg-bg text-ink flex flex-col p-[1.6vmin] gap-[1.6vmin]" style={{ ...(dark ? DARK : {}), fontSize: `${zoom}%` }} data-dark={dark ? "1" : "0"}>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <AutoRefresh seconds={30} />
      {w && boardOn && main && <LiveScores workoutIds={[w.id]} every={3000} since={readAt} />}
      <Suspense>
        <TvControls programs={programs.map((p) => ({ key: p.key, name: p.name }))} program={program?.key ?? ""} day={day} today={today}
          parts={sections.map((s, i) => ({ i, key: keys[i], label: sectionLabel(s), shown: shown.includes(i) }))}
          dark={dark} clock={clock} board={boardOn} ann={annOn} ch={chOn} hasBoard={!!w && scored.length > 0} hasAnn={anns.length > 0} hasCh={!!ch} />
      </Suspense>
      <header className="flex flex-wrap items-baseline gap-x-[2vmin] gap-y-1 shrink-0">
        <h1 className="text-[5.5vmin] font-black tracking-tight leading-none">{w?.title || program?.name || "Workout"}</h1>
        {w?.benchmark && <span className="text-[3.6vmin] font-bold text-brand-strong">{w.benchmark}</span>}
        <span className="ml-auto text-[3vmin] text-muted">{ctx.gymName} · {fmtYmd(day, { weekday: "long", month: "long", day: "numeric" })}</span>
        {clock && <span className="text-[5vmin] font-black leading-none"><TvClock tz={tz} /></span>}
      </header>
      {!w && <p className="text-[4vmin] text-muted shrink-0">No workout posted for {day === today ? "today" : "this day"} yet.</p>}
      <TvBoard cards={cards} storeKey={`tv-layout:${ctx.gymId}:${program?.key ?? ""}`} zoom={zoom} />
    </div>
  );
}
