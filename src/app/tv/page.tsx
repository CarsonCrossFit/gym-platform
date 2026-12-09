import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle } from "@/components/theme";
import { WorkoutView } from "@/components/workouts/workout-view";
import { Leaderboard } from "@/components/workouts/leaderboard";
import { AutoRefresh } from "./auto-refresh";
import { localDate, fmtYmd } from "@/lib/time";
import { workoutPrograms, sectionLabel, type Section } from "@/lib/workouts";

export const metadata = { title: "TV" };

/** Full-screen whiteboard for the gym TV: today's workout and the live leaderboard. Refreshes itself. */
export default async function TvPage({ searchParams }: { searchParams: Promise<{ program?: string; day?: string }> }) {
  const ctx = await requireContext(STAFF);
  const sp = await searchParams;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : localDate(new Date(), tz);
  const programs = workoutPrograms(ctx.settings.programs);
  const program = programs.find((p) => p.key === sp.program) ?? programs[0];
  const supabase = await supabaseServer();
  const { data: w } = await supabase.from("workouts").select("id, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("program_key", program?.key ?? "").eq("day", day).maybeSingle();
  const sections = (w?.sections ?? []) as Section[];
  const scored = sections.map((s, i) => ({ s, i })).filter((x) => x.s.score !== "none");
  const main = scored.find((x) => x.s.kind === "wod") ?? scored[scored.length - 1];
  return (
    <div className="min-h-dvh bg-bg p-8 text-ink">
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <AutoRefresh seconds={30} />
      <header className="flex items-baseline gap-4 mb-6">
        <h1 className="text-5xl font-black tracking-tight">{w?.title || program?.name || "Workout"}</h1>
        {w?.benchmark && <span className="text-3xl font-bold text-brand-strong">{w.benchmark}</span>}
        <span className="ml-auto text-3xl text-muted">{ctx.gymName} · {fmtYmd(day, { weekday: "long", month: "long", day: "numeric" })}</span>
      </header>
      {!w ? <p className="text-4xl text-muted">No workout posted for today yet.</p> : (
        <div className="grid gap-8 grid-cols-[1.6fr_1fr] items-start">
          <WorkoutView sections={sections} big />
          {main && (
            <div className="rounded-2xl border border-line bg-surface p-6 sticky top-8">
              <h2 className="text-3xl font-bold mb-3">Leaderboard · {sectionLabel(main.s)}</h2>
              <Leaderboard workoutId={w.id} section={main.i} big />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
