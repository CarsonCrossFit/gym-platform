import Link from "@/components/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { localDate, addDays, fmtYmd } from "@/lib/time";
import { workoutPrograms, sectionLabel, type Section } from "@/lib/workouts";
import { searchTerms, matchWorkout } from "@/lib/workout-search";
import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { WorkoutSearchBox } from "./box";

export const metadata = { title: "Search workouts" };

const SUGGEST = ["Deadlift", "Back squat", "Clean", "Snatch", "Thrusters", "Wall balls", "Run", "Row"];

function ago(day: string, today: string) {
  const n = Math.round((Date.parse(today) - Date.parse(day)) / 86400000);
  if (n === 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 14) return `${n} days ago`;
  if (n < 60) return `${Math.round(n / 7)} weeks ago`;
  return `${Math.round(n / 30)} months ago`;
}

export default async function WorkoutSearch({ searchParams }: { searchParams: Promise<{ q?: string; program?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const programs = workoutPrograms(ctx.settings.programs);
  const progName = (k: string) => programs.find((p) => p.key === k)?.name ?? k;
  const terms = searchTerms(q);

  type Hit = { id: string; day: string; program_key: string; title: string; parts: { label: string; lines: string[]; section: number }[] };
  let hits: Hit[] = [];
  const scores = new Map<string, string>();
  if (terms.length) {
    const supabase = await supabaseServer();
    // the last year of workouts this person may see (RLS: posted, released, covered by their plan), newest first
    const [{ data }, { me }] = await Promise.all([
      supabase.from("workouts").select("id, day, program_key, title, sections").eq("gym_id", ctx.gymId)
        .lte("day", today).gte("day", addDays(today, -365)).order("day", { ascending: false }).limit(2000),
      myFamily(ctx),
    ]);
    for (const w of data ?? []) {
      if (sp.program && w.program_key !== sp.program) continue;
      const secs = (w.sections ?? []) as Section[];
      const m = matchWorkout(w.title ?? "", secs, terms);
      if (!m.length) continue;
      hits.push({ id: w.id, day: w.day, program_key: w.program_key, title: w.title ?? "", parts: m.map((x) => ({ section: x.index, lines: x.lines, label: x.index >= 0 ? sectionLabel(secs[x.index]) : "" })) });
    }
    hits = hits.slice(0, 40);
    if (me && hits.length) {
      const { data: sc } = await supabase.from("workout_scores").select("workout_id, section, display").eq("person_id", me.id).in("workout_id", hits.map((h) => h.id));
      for (const s of sc ?? []) scores.set(`${s.workout_id}:${s.section}`, s.display as string);
    }
  }
  const progKeys = [...new Set(hits.map((h) => h.program_key))];
  const last = hits[0];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/app/workout" aria-label="Back to Workout" className="grid h-11 w-11 -ml-2 place-items-center rounded-lg text-muted hover:bg-black/5"><ChevronLeft size={22} /></Link>
        <h1 className="text-2xl font-bold tracking-tight">Search workouts</h1>
      </div>
      <WorkoutSearchBox initial={q} />

      {!q && (
        <div className="space-y-2">
          <p className="text-sm text-muted">Find the last time a movement was in the strength or WOD. Try:</p>
          <div className="flex flex-wrap gap-2" data-testid="search-suggest">
            {SUGGEST.map((s) => <Link key={s} href={`/app/workout/search?q=${encodeURIComponent(s)}`} className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-3.5 text-sm font-medium">{s}</Link>)}
          </div>
        </div>
      )}

      {q && !hits.length && <p className="text-sm text-muted" role="status" data-testid="search-none">No strength or WOD in the last year mentions “{q}”. Try a shorter word, like “squat”.</p>}

      {last && (
        <div className="rounded-2xl border border-brand/30 bg-brand/5 p-4" data-testid="search-last">
          <p className="text-sm text-muted flex items-center gap-1.5"><History size={16} aria-hidden />Last time</p>
          <p className="text-lg font-bold">{fmtYmd(last.day, { weekday: "short", month: "short", day: "numeric" })} <span className="font-normal text-muted text-base">· {ago(last.day, today)}</span></p>
          <p className="text-sm text-muted">{progName(last.program_key)}{hits.length > 1 ? ` · ${hits.length}${hits.length === 40 ? "+" : ""} times in the last year` : ""}</p>
        </div>
      )}

      {progKeys.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 scrollbar-none">
          {[null, ...progKeys].map((k) => (
            <Link key={k ?? "all"} href={`/app/workout/search?q=${encodeURIComponent(q)}${k ? `&program=${k}` : ""}`}
              className={`h-8 px-3 shrink-0 rounded-full text-sm grid place-items-center border ${(sp.program ?? null) === k ? "bg-ink text-white border-ink" : "border-line bg-surface"}`}>{k ? progName(k) : "All"}</Link>
          ))}
        </div>
      )}

      <ul className="space-y-2" data-testid="search-results">
        {hits.map((h) => (
          <li key={h.id}>
            <Link href={`/app/workout?day=${h.day}&program=${h.program_key}`} data-hit={h.day} className="block rounded-2xl border border-line bg-surface px-4 py-3 hover:bg-black/[0.02]">
              <div className="flex items-baseline gap-2">
                <span className="font-semibold">{fmtYmd(h.day, { weekday: "short", month: "short", day: "numeric" })}</span>
                <span className="text-xs text-muted">{ago(h.day, today)}</span>
                <span className="ml-auto text-xs text-muted truncate">{progName(h.program_key)}</span>
                <ChevronRight size={16} className="shrink-0 text-muted self-center" aria-hidden />
              </div>
              {h.title && <p className="text-sm font-medium leading-snug">{h.title}</p>}
              {h.parts.filter((p) => p.section >= 0).map((p) => (
                <div key={p.section} className="mt-1.5 text-sm">
                  <p className="text-xs font-semibold text-muted">{p.label}{scores.get(`${h.id}:${p.section}`) && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">You: {scores.get(`${h.id}:${p.section}`)}</span>}</p>
                  {p.lines.map((l, i) => <p key={i} className="leading-snug">{l}</p>)}
                </div>
              ))}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
