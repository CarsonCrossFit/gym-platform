import { Suspense } from "react";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle } from "@/components/theme";
import { WorkoutView } from "@/components/workouts/workout-view";
import { Leaderboard } from "@/components/workouts/leaderboard";
import { AutoRefresh } from "./auto-refresh";
import { TvControls, TvClock } from "./tv-controls";
import { localDate, fmtYmd } from "@/lib/time";
import { workoutPrograms, sectionLabel, type Section } from "@/lib/workouts";
import { liveAnnouncements } from "@/lib/announcements";
import { Megaphone } from "lucide-react";

export const metadata = { title: "TV" };

const DARK = { "--bg": "#0b0b0c", "--surface": "#17171a", "--ink": "#f4f4f5", "--muted": "#a1a1aa", "--line": "#2c2c33" } as React.CSSProperties;
const COLS: Record<string, string> = { "1": "grid-cols-1", "2": "grid-cols-2", "3": "grid-cols-3", "4": "grid-cols-4", auto: "grid-cols-[repeat(auto-fit,minmax(22em,1fr))]" };

/**
 * Full-screen whiteboard for the gym TV: today's workout, the live leaderboard, announcements and a clock.
 * Settings (program, day, which parts, text size, columns, dark mode) live in the link, so a bookmarked TV keeps them.
 */
export default async function TvPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireContext(STAFF);
  const sp = await searchParams;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today;
  const programs = workoutPrograms(ctx.settings.programs);
  const program = programs.find((p) => p.key === sp.program) ?? programs[0];
  const zoom = Math.min(250, Math.max(50, Math.round(Number(sp.z) || 100)));
  const dark = sp.dark === "1", clock = sp.clock !== "0", board = sp.lb !== "0", annOn = sp.ann !== "0";
  const cols = sp.cols && COLS[sp.cols] ? sp.cols : "auto";
  const supabase = await supabaseServer();
  const [{ data: w }, anns] = await Promise.all([
    supabase.from("workouts").select("id, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("program_key", program?.key ?? "").eq("day", day).maybeSingle(),
    annOn ? liveAnnouncements(ctx.gymId, today, "tv") : Promise.resolve([]),
  ]);
  const sections = (w?.sections ?? []) as Section[];
  const hideParam = sp.hide;
  const hidden = hideParam === undefined ? sections.map((s, i) => (s.tv === false ? i : -1)).filter((i) => i >= 0)
    : hideParam === "none" ? [] : hideParam.split(",").map(Number).filter(Number.isInteger);
  const shown = sections.map((_, i) => i).filter((i) => !hidden.includes(i));
  const scored = sections.map((s, i) => ({ s, i })).filter((x) => x.s.score !== "none" && shown.includes(x.i));
  const main = scored.find((x) => x.s.kind === "wod") ?? scored[scored.length - 1];
  const side = (board && main) || anns.length > 0;
  return (
    <div className="min-h-dvh bg-bg p-[2em] text-ink" style={{ ...(dark ? DARK : {}), fontSize: `${zoom}%` }} data-dark={dark ? "1" : "0"}>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <AutoRefresh seconds={30} />
      <Suspense>
        <TvControls programs={programs.map((p) => ({ key: p.key, name: p.name }))} program={program?.key ?? ""} day={day} today={today}
          parts={sections.map((s, i) => ({ i, label: sectionLabel(s), shown: shown.includes(i) }))} zoom={zoom} dark={dark} clock={clock} board={board} ann={annOn} cols={cols} />
      </Suspense>
      <header className="flex flex-wrap items-baseline gap-x-[1em] gap-y-2 mb-[1.5em]">
        <h1 className="text-[3em] font-black tracking-tight leading-none">{w?.title || program?.name || "Workout"}</h1>
        {w?.benchmark && <span className="text-[1.9em] font-bold text-brand-strong">{w.benchmark}</span>}
        <span className="ml-auto text-[1.6em] text-muted">{ctx.gymName} · {fmtYmd(day, { weekday: "long", month: "long", day: "numeric" })}</span>
        {clock && <span className="text-[2.6em] font-black leading-none"><TvClock tz={tz} /></span>}
      </header>
      {!w ? <p className="text-[2.2em] text-muted">No workout posted for {day === today ? "today" : "this day"} yet.</p> : (
        <div className={side ? "grid gap-[2em] grid-cols-[1.7fr_1fr] items-start" : ""}>
          <WorkoutView sections={sections} only={shown} big wideLevels={cols !== "1"} className={`grid gap-[1.25em] space-y-0 items-start ${COLS[cols]}`} />
          {side && (
            <div className="space-y-[1.5em] sticky top-[2em]">
              {board && main && (
                <div className="rounded-2xl border border-line bg-surface p-[1.5em]">
                  <h2 className="text-[1.9em] font-bold mb-3">Leaderboard · {sectionLabel(main.s)}</h2>
                  <Leaderboard workoutId={w.id} section={main.i} big />
                </div>
              )}
              {anns.length > 0 && <TvAnnouncements anns={anns} />}
            </div>
          )}
        </div>
      )}
      {!w && anns.length > 0 && <div className="mt-[2em] max-w-[50em]"><TvAnnouncements anns={anns} /></div>}
    </div>
  );
}

function TvAnnouncements({ anns }: { anns: { id: string; title: string; body: string }[] }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-[1.5em]" data-testid="tv-announcements">
      <h2 className="text-[1.6em] font-bold mb-2 inline-flex items-center gap-2"><Megaphone className="size-[1em] text-brand-strong" />Announcements</h2>
      <ul className="space-y-[0.9em]">
        {anns.map((a) => (
          <li key={a.id}>
            <div className="text-[1.5em] font-semibold leading-snug">{a.title}</div>
            {a.body && <p className="text-[1.2em] text-muted whitespace-pre-line leading-snug">{a.body}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
