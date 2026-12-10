import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Badge, Card } from "@/components/ui";
import { LIFTS, liftLabel, levelNames, type LevelNames } from "@/lib/workouts";
import { localDate, addDays, fmtYmd } from "@/lib/time";
import { cn } from "@/lib/utils";
import { LiftLogger, PercentCalc, PrSearch } from "./lifts-client";
import { PhoneFold } from "@/components/phone-fold";
import { PrChart } from "@/components/stats/pr-chart";
import { Dumbbell, ExternalLink, Trophy, RotateCcw, ChevronRight, ChevronLeft } from "lucide-react";

export const metadata = { title: "Lifts & PRs" };

type Log = { id: string; lift: string; reps: number; weight_lb: number; on_date: string; is_pr: boolean; score_id: string | null };
type Bench = { display: string; division: string; is_pr: boolean; workouts: { day: string; benchmark: string } };

export default async function LiftsPage({ searchParams }: { searchParams: Promise<{ who?: string; lift?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const { family } = await myFamily(ctx);
  const who = family.find((f) => f.id === sp.who) ?? family[0];
  if (!who) return <Card className="p-6 text-center text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</Card>;
  const [{ data: logs }, { data: bench }, { data: past }] = await Promise.all([
    supabase.from("lift_logs").select("id, lift, reps, weight_lb, on_date, is_pr, score_id").eq("person_id", who.id).order("on_date", { ascending: false }).limit(500),
    supabase.from("workout_scores").select("display, division, is_pr, workouts!inner(day, benchmark)").eq("person_id", who.id).not("workouts.benchmark", "is", null),
    supabase.from("imported_results").select("id, on_date, name, display, division, note").eq("person_id", who.id).order("on_date", { ascending: false }).limit(1000),
  ]);
  const all = (logs ?? []) as Log[];
  // best per lift + reps
  const best = new Map<string, Log>();
  for (const l of all) { const k = `${l.lift}:${l.reps}`; const b = best.get(k); if (!b || Number(l.weight_lb) > Number(b.weight_lb)) best.set(k, l); }
  // the usual lifts first, then anything else brought over from another app (kettlebell, thruster, ...)
  const known = new Set<string>(LIFTS.map((l) => l.key));
  const others = [...new Set(all.map((l) => l.lift))].filter((k) => !known.has(k)).sort().map((k) => ({ key: k, label: liftLabel(k), oly: false }));
  const lifts = [...LIFTS.filter((l) => [...best.keys()].some((k) => k.startsWith(`${l.key}:`))), ...others];
  type Past = { id: string; on_date: string; name: string; display: string; division: string | null; note: string | null };
  const pastBy = new Map<string, Past[]>();
  for (const r of (past ?? []) as Past[]) pastBy.set(r.name, [...(pastBy.get(r.name) ?? []), r]);
  const maxes = Object.fromEntries(LIFTS.map((l) => [l.key, Number(best.get(`${l.key}:1`)?.weight_lb ?? 0)]));
  const benches = new Map<string, Bench[]>();
  for (const b of (bench ?? []) as unknown as Bench[]) { const k = b.workouts.benchmark; benches.set(k, [...(benches.get(k) ?? []), b]); }
  const lift = ctx.settings.contact.lift_check_url;
  const whoQ = family.length > 1 && who.id !== family[0].id ? `&who=${who.id}` : "";

  // One lift: every rep scheme's best, the progress chart and the full history.
  const one = sp.lift && lifts.find((l) => l.key === sp.lift);
  if (one) {
    const mine = all.filter((l) => l.lift === one.key);
    const reps = [...best.entries()].filter(([k]) => k.split(":")[0] === one.key).map(([, v]) => v).sort((a, b) => a.reps - b.reps);
    return (
      <div className="space-y-4" data-testid="lift-detail">
        <Link href={`/app/lifts${whoQ ? `?${whoQ.slice(1)}` : ""}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted"><ChevronLeft size={16} />All lifts</Link>
        <h1 className="text-2xl font-black tracking-tight">{one.label}</h1>
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 scrollbar-none">
          {reps.map((r) => (
            <div key={r.reps} className="shrink-0 rounded-xl border border-line bg-surface px-4 py-3 min-w-28">
              <p className="text-xs text-muted">{r.reps === 1 ? "1-rep max" : `${r.reps}-rep max`}</p>
              <p className="text-xl font-bold tabular-nums">{+Number(r.weight_lb).toFixed(1)} lb</p>
              <p className="text-xs text-muted">{fmtYmd(r.on_date, { month: "short", day: "numeric", year: "2-digit" })}</p>
            </div>
          ))}
        </div>
        {mine.length > 1 && <Card className="p-4"><h2 className="font-semibold mb-3">Progress</h2><PrChart logs={mine.map((l) => ({ ...l, weight_lb: Number(l.weight_lb) }))} /></Card>}
        {one.key in maxes && maxes[one.key] > 0 && <Card className="p-4"><h2 className="font-semibold mb-3">Percentages</h2><PercentCalc maxes={maxes} initial={one.key} /></Card>}
        <section>
          <h2 className="font-semibold mb-2">Every time you logged it</h2>
          <Card><ul className="divide-y divide-line text-sm">
            {mine.map((l) => (
              <li key={l.id} className="flex items-center gap-2 px-4 py-2.5">
                <span className="text-muted w-24">{fmtYmd(l.on_date, { month: "short", day: "numeric", year: "2-digit" })}</span>
                <span className="flex-1">{l.reps === 1 ? "1 rep" : `${l.reps} reps`}</span>
                {l.is_pr && <Badge tone="yellow"><Trophy size={12} />PR</Badge>}
                <span className="font-semibold tabular-nums">{+Number(l.weight_lb).toFixed(1)} lb</span>
              </li>
            ))}
          </ul></Card>
        </section>
        <PhoneFold title="Log this lift" summary="Add a new set or max">
          <div className="p-4"><LiftLogger personId={who.id} today={today} initial={one.key} /></div>
        </PhoneFold>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-prs>
      <h1 className="text-2xl font-black tracking-tight">Lifts & PRs</h1>
      <PrSearch />
      {family.length > 1 && (
        <div className="flex items-center gap-2 text-sm">
          {family.map((f) => <Link key={f.id} href={`/app/lifts?who=${f.id}`} className={cn("h-8 px-3 inline-flex items-center rounded-full border", f.id === who.id ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>{f.isMe ? "Me" : f.first_name}</Link>)}
        </div>
      )}

      <section data-find-section>
        <h2 className="font-semibold mb-2">Best lifts</h2>
        {lifts.length ? (
          <Card><ul className="divide-y divide-line">
            {lifts.map((l) => {
              const reps = [...best.entries()].filter(([k]) => k.split(":")[0] === l.key).map(([, v]) => v).sort((a, b) => a.reps - b.reps);
              return (
                <li key={l.key} data-find={`${l.label} ${l.key.replace(/_/g, " ")}`}>
                  <Link href={`/app/lifts?lift=${l.key}${whoQ}`} className="flex items-center gap-2 px-4 py-3 active:bg-bg hover:bg-bg">
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2"><span className="font-semibold">{l.label}</span>{l.oly && <Badge tone="violet">Olympic</Badge>}</span>
                      <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                        {reps.map((r) => <span key={r.reps}><span className="text-muted">{r.reps === 1 ? "1RM" : `${r.reps}RM`}</span> <span className="font-semibold tabular-nums">{+Number(r.weight_lb).toFixed(1)} lb</span> <span className="text-xs text-muted">{fmtYmd(r.on_date, { month: "short", day: "numeric" })}</span></span>)}
                      </span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul></Card>
        ) : <Card className="p-5 text-sm text-muted">No lifts logged yet. Log one below, or log a strength score on the workout page and it shows up here.</Card>}
      </section>

      <div className="space-y-3" data-hide-when-searching>
        <PhoneFold title="Log a lift" summary="New max or a heavy set" header>
          <div className="p-4"><LiftLogger personId={who.id} today={today} /></div>
        </PhoneFold>
        <PhoneFold title="Percent calculator" summary="Work out 50–100% of your max" header>
          <div className="p-4"><PercentCalc maxes={maxes} /></div>
        </PhoneFold>
      </div>

      <section data-find-section>
        <h2 className="font-semibold mb-2">Benchmarks</h2>
        {benches.size ? (
          <div className="space-y-3">
            {[...benches.entries()].map(([name, rows]) => {
              const sorted = rows.sort((a, b) => b.workouts.day.localeCompare(a.workouts.day));
              const last = sorted[0].workouts.day;
              const due = /foundations/i.test(name) && last <= addDays(today, -90);
              return (
                <Card key={name} className="p-4" data-find={name}>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold flex-1">{name}</span>
                    {due && <Badge tone="yellow"><RotateCcw size={12} />Retest due</Badge>}
                  </div>
                  {due && <p className="text-sm text-muted mt-1">It&apos;s been 90+ days since your last try. Ask a coach to retest it in your next class.</p>}
                  <ul className="mt-2 space-y-1 text-sm">
                    {sorted.map((r, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="text-muted w-24">{fmtYmd(r.workouts.day, { month: "short", day: "numeric", year: "2-digit" })}</span>
                        <span className="font-semibold tabular-nums">{r.display}</span>
                        <span className="text-xs text-muted">{levelNames(ctx.settings.rules)[r.division as keyof LevelNames] ?? r.division}</span>
                        {r.is_pr && <Badge tone="yellow"><Trophy size={12} />PR</Badge>}
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        ) : <Card className="p-5 text-sm text-muted">Benchmark workouts (like Fran or the Foundations 7-minute test) show up here so you can see your progress.</Card>}
      </section>

      {pastBy.size > 0 && (
        <section data-testid="past-results" data-find-section>
          <h2 className="font-semibold">Past results</h2>
          <p className="text-sm text-muted mb-2">Brought over from the app you used before.</p>
          <Card><ul className="divide-y divide-line text-sm">
            {[...pastBy.entries()].slice(0, 60).map(([name, rows]) => (
              <li key={name} className="px-4 py-3" data-past={name} data-find={name}>
                <p className="font-semibold">{name}{rows.length > 1 && <span className="ml-2 text-xs font-normal text-muted">{rows.length} times</span>}</p>
                <ul className="mt-1 space-y-0.5">
                  {rows.slice(0, 5).map((r) => (
                    <li key={r.id} className="flex items-center gap-2">
                      <span className="text-muted w-24">{fmtYmd(r.on_date, { month: "short", day: "numeric", year: "2-digit" })}</span>
                      <span className="font-semibold tabular-nums">{r.display}</span>
                      {r.division && <span className="text-xs text-muted">{levelNames(ctx.settings.rules)[r.division as keyof LevelNames] ?? r.division}</span>}
                      {r.note && <span className="text-xs text-muted truncate">{r.note}</span>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul></Card>
        </section>
      )}

      <section data-hide-when-searching>
        <h2 className="font-semibold mb-2">Recent</h2>
        <Card><ul className="divide-y divide-line text-sm">
          {all.slice(0, 15).map((l) => (
            <li key={l.id} className="flex items-center gap-2 px-4 py-2">
              <span className="text-muted w-16">{fmtYmd(l.on_date, { month: "short", day: "numeric" })}</span>
              <span className="flex-1">{liftLabel(l.lift)} {l.reps > 1 ? `× ${l.reps}` : ""}</span>
              {l.is_pr && <Trophy size={14} className="text-amber-600" />}
              <span className="font-semibold tabular-nums">{+Number(l.weight_lb).toFixed(1)} lb</span>
            </li>
          ))}
          {!all.length && <li className="px-4 py-3 text-muted">Nothing yet.</li>}
        </ul></Card>
      </section>

      {lift && (
        <a href={lift} target="_blank" rel="noreferrer" className="block">
          <Card className="p-4 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-ink text-white"><Dumbbell size={20} /></div>
            <div className="flex-1"><p className="font-semibold">Lift Check</p><p className="text-sm text-muted">Film a lift, get instant form feedback</p></div>
            <ExternalLink size={18} className="text-muted" />
          </Card>
        </a>
      )}
    </div>
  );
}
