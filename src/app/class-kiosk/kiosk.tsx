"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/theme";
import { Avatar, Button } from "@/components/ui";
import { Sheet } from "@/components/sheet";
import { buzz } from "@/components/phone-helpers";
import { AddPerson, WaiverFix, useResumeAfterWaiver } from "@/components/roster";
import { WorkoutView } from "@/components/workouts/workout-view";
import { ScoreLogger, type Mine } from "@/app/app/workout/score-logger";
import { checkIn, undoCheckIn, searchPeople, type BookResult } from "@/lib/booking-actions";
import { PercentCalc } from "@/app/app/lifts/lifts-client";
import { kioskPrs, type KioskPr } from "./actions";
import { sectionLabel, formatLine, levelOptions, type LevelNames, type Section } from "@/lib/workouts";
import { fmtYmd, addDays } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { RosterRow } from "@/lib/roster";
import { Check, ChevronLeft, LogOut, RefreshCw, Trophy, UserPlus, Users, ClipboardList, Dumbbell, Loader2, CheckCheck, Medal, Search } from "lucide-react";

export type KioskClass = {
  id: string; name: string; starts_at: string; ends_at: string; program: string; programName: string;
  booked: number; here: number; capacity: number; coach: string; mine: boolean;
};
export type KioskScore = Mine & { person_id: string };

const TONE: Record<string, string> = { red: "text-red-700", yellow: "text-amber-700", green: "text-emerald-700", blue: "text-blue-700", violet: "text-violet-700", gray: "text-muted", pink: "text-pink-700", outline: "text-muted" };
type Tab = "checkin" | "scores" | "prs" | "workout";

/**
 * Coach kiosk (tablet by the whiteboard): one screen per class with three big tabs:
 * Check in (tap a person), Scores (tap a person, type the score), Workout (read it big).
 */
export function CoachKiosk({ gymName, logo, tz, day, today, classes, selected, rows, workout, scores, names, canWaive, exitHref }: {
  gymName: string; logo: string | null; tz: string; day: string; today: string;
  classes: KioskClass[]; selected: string | null; rows: RosterRow[];
  workout: { id: string; title: string | null; sections: Section[]; notes: string | null } | null;
  scores: KioskScore[]; names: LevelNames; canWaive: boolean; exitHref: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("checkin");
  const [clock, setClock] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<(BookResult & { pid?: string; act?: "book" | "checkin" }) | null>(null);
  const [adding, setAdding] = useState(false);
  const [scoring, setScoring] = useState<RosterRow | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  const [, start] = useTransition();
  const sheetOpen = adding || !!scoring;
  const open = useRef(sheetOpen);
  useEffect(() => { open.current = sheetOpen; }, [sheetOpen]);
  const [nowMs, setNowMs] = useState(0);

  const scored = (workout?.sections ?? []).map((s, i) => ({ s, i })).filter(({ s }) => s.score !== "none");
  const [part, setPart] = useState<number | null>(null);
  const partIdx = part != null && scored.some((p) => p.i === part) ? part : scored[scored.length - 1]?.i ?? null;
  const current = classes.find((c) => c.id === selected) ?? null;
  const fmt = (at: string) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });

  useEffect(() => {
    const t = () => { setClock(new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })); setNowMs(new Date().getTime()); };
    t(); const i = setInterval(t, 15000); return () => clearInterval(i);
  }, [tz]);
  // keep the roster fresh (people booking from their phones, other coaches checking in), but never under an open sheet
  useEffect(() => {
    const i = setInterval(() => { if (!open.current && document.visibilityState === "visible") router.refresh(); }, 30000);
    return () => clearInterval(i);
  }, [router]);

  // open with the picked class in view in the strip
  useEffect(() => { document.querySelector("[data-kiosk-class][aria-current=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, []);

  const active = rows.filter((r) => ["booked", "attended", "no_show"].includes(r.status));
  const waiting = rows.filter((r) => r.status === "waitlisted");
  const here = active.filter((r) => r.status === "attended");
  const notYet = active.filter((r) => r.status !== "attended");
  const scoreOf = (personId: string, section: number) => scores.find((s) => s.person_id === personId && s.section === section) ?? null;

  const go = (q: Record<string, string>) => router.push(`/class-kiosk?${new URLSearchParams({ d: day, ...q })}`);

  const toggle = (r: RosterRow) => {
    if (busy) return;
    setBusy(r.booking_id); setMsg(null);
    start(async () => {
      const res = r.status === "attended" ? await undoCheckIn(r.booking_id) : await checkIn(r.person_id, selected, "coach");
      if (!res.ok) setMsg({ ...res, pid: r.person_id, act: "checkin" }); else if (r.status !== "attended") buzz();
      setBusy(null); router.refresh();
    });
  };
  const started = !!current && nowMs > 0 && new Date(current.starts_at).getTime() - 15 * 60000 < nowMs;
  useResumeAfterWaiver(selected, started, (m) => { setMsg(m); router.refresh(); });
  const checkAll = () => {
    if (!selected || allBusy) return;
    setAllBusy(true); setMsg(null);
    start(async () => {
      for (const r of notYet) {
        const res = await checkIn(r.person_id, selected, "coach");
        if (!res.ok) { setMsg({ ...res, message: `${r.first_name}: ${res.message}`, pid: r.person_id, act: "checkin" }); break; }
      }
      buzz(); setAllBusy(false); router.refresh();
    });
  };

  // score list: people here first, then the rest of the class; scored people sink below the ones still to do
  const scoreRows = [...here, ...notYet].sort((a, b) => partIdx == null ? 0 : Number(!!scoreOf(a.person_id, partIdx)) - Number(!!scoreOf(b.person_id, partIdx)));
  const doneCount = partIdx == null ? 0 : scoreRows.filter((r) => scoreOf(r.person_id, partIdx)).length;

  return (
    <div className="min-h-dvh bg-bg text-ink flex flex-col" data-testid="class-kiosk">
      {/* top bar: gym, day, clock, refresh, exit */}
      <header className="sticky top-0 z-20 bg-surface border-b border-line">
        <div className="flex items-center gap-3 px-4 sm:px-6 min-h-16">
          <Logo name={gymName} logo={logo} size={36} />
          <div className="min-w-0">
            <p className="truncate font-semibold leading-tight">{gymName}</p>
            <p className="text-sm text-muted leading-tight">Class kiosk</p>
          </div>
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <button type="button" onClick={() => go({ d: addDays(day, -1) })} disabled={day <= addDays(today, -7)} className="h-11 w-11 grid place-items-center rounded-lg hover:bg-black/5 disabled:opacity-30" aria-label="Day before"><ChevronLeft size={20} /></button>
            <span className="text-sm font-medium whitespace-nowrap" data-testid="kiosk-day">{day === today ? "Today" : fmtYmd(day)}</span>
            {day !== today && <button type="button" onClick={() => go({ d: today })} className="ml-1 h-9 rounded-full border border-line px-3 text-sm font-medium">Today</button>}
            <span className="ml-3 hidden sm:inline text-2xl font-semibold tabular-nums">{clock}</span>
            <button type="button" onClick={() => router.refresh()} className="ml-1 h-11 w-11 grid place-items-center rounded-lg text-muted hover:bg-black/5" aria-label="Refresh" title="Refresh"><RefreshCw size={18} /></button>
            <Link href={exitHref} className="h-11 w-11 grid place-items-center rounded-lg text-muted hover:bg-black/5" aria-label="Exit kiosk" title="Exit kiosk"><LogOut size={18} /></Link>
          </div>
        </div>
        {/* today's classes */}
        <nav className="flex gap-2 overflow-x-auto px-4 sm:px-6 pb-3 [scrollbar-width:none]" data-testid="kiosk-classes" aria-label="Classes">
          {classes.length === 0 && <p className="text-sm text-muted py-2">No classes on this day.</p>}
          {classes.map((c) => {
            const on = c.id === selected;
            const past = nowMs > 0 && new Date(c.ends_at).getTime() < nowMs;
            return (
              <button key={c.id} type="button" onClick={() => go({ s: c.id })} data-kiosk-class={c.id} aria-current={on ? "true" : undefined}
                className={cn("shrink-0 rounded-xl border px-3.5 py-2 text-left min-w-[128px]", on ? "border-brand bg-brand text-white" : "border-line bg-surface", !on && past && "opacity-60")}>
                <span className="block text-base font-semibold leading-tight">{fmt(c.starts_at)}</span>
                <span className={cn("block text-xs leading-tight truncate max-w-[160px]", on ? "text-white/85" : "text-muted")}>{c.name} · {c.here}/{c.booked}{c.mine ? " · You" : ""}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {current ? (
        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 space-y-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-3xl font-semibold leading-tight">{current.name} · {fmt(current.starts_at)}</h1>
              <p className="text-muted">{current.coach ? `Coach ${current.coach}` : "No coach"}</p>
            </div>
            <div className="ml-auto flex gap-4 text-center" data-testid="kiosk-counts">
              <div><p className="text-3xl font-semibold tabular-nums" data-count="here">{here.length}</p><p className="text-xs text-muted">Here</p></div>
              <div><p className="text-3xl font-semibold tabular-nums" data-count="booked">{active.length}</p><p className="text-xs text-muted">Booked</p></div>
              {waiting.length > 0 && <div><p className="text-3xl font-semibold tabular-nums">{waiting.length}</p><p className="text-xs text-muted">Waitlist</p></div>}
            </div>
          </div>

          {/* three big tabs */}
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2 rounded-xl bg-surface border border-line p-1" role="tablist">
            {([["checkin", "Check in", Users], ["scores", "Scores", Trophy], ["prs", "PRs & %", Medal], ["workout", "Workout", Dumbbell]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-kiosk-tab={k}
                className={cn("h-12 rounded-lg flex items-center justify-center gap-1.5 sm:gap-2 text-sm sm:text-base font-semibold whitespace-nowrap", tab === k ? "bg-brand text-white" : "text-muted hover:bg-black/5")}>
                <Icon size={19} aria-hidden className="hidden min-[480px]:block" />{label}
              </button>
            ))}
          </div>

          {msg && !msg.ok && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-red-900" role="alert" data-testid="kiosk-msg">
              {msg.message}<WaiverFix res={msg} personId={msg.pid ?? null} act={msg.act ?? "checkin"} extra={selected ? { s: selected, d: day } : {}} />
            </div>
          )}

          {tab === "checkin" && (
            <section className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button size="lg" variant="secondary" onClick={() => setAdding(true)} data-testid="kiosk-add"><UserPlus size={18} />Add someone</Button>
                {notYet.length > 1 && <Button size="lg" variant="secondary" onClick={checkAll} disabled={allBusy} data-testid="kiosk-check-all">{allBusy ? <Loader2 size={18} className="animate-spin" /> : <CheckCheck size={18} />}Check in all {notYet.length}</Button>}
              </div>
              {active.length === 0 && <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">Nobody booked yet. Tap Add someone for walk-ins.</p>}
              <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3" data-testid="kiosk-roster">
                {active.map((r) => {
                  const inn = r.status === "attended";
                  return (
                    <li key={r.booking_id}>
                      <button type="button" onClick={() => toggle(r)} disabled={busy === r.booking_id} aria-pressed={inn} data-kiosk-person={r.person_id} data-here={inn ? "1" : "0"}
                        className={cn("relative w-full h-full min-h-[132px] rounded-2xl border-2 p-3 flex flex-col items-center justify-center gap-1.5 text-center transition-colors",
                          inn ? "border-emerald-500 bg-emerald-50" : "border-line bg-surface hover:border-brand")}>
                        <span className={cn("absolute top-2 right-2 h-7 w-7 rounded-full grid place-items-center", inn ? "bg-emerald-500 text-white" : "border-2 border-line")}>
                          {busy === r.booking_id ? <Loader2 size={15} className="animate-spin text-muted" /> : inn && <Check size={17} strokeWidth={3} />}
                        </span>
                        <Avatar name={r.name} src={r.photo} size={52} />
                        <span className="font-semibold leading-tight line-clamp-2 break-words">{r.name}</span>
                        {r.flags.length > 0 && (
                          <span className="text-xs leading-tight line-clamp-2">
                            {r.flags.slice(0, 3).map((f, i) => <span key={f.label} className={TONE[f.tone] ?? "text-muted"}>{i ? " · " : ""}{f.label}</span>)}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {waiting.length > 0 && (
                <div>
                  <h2 className="text-sm font-semibold text-muted mb-2">Waitlist</h2>
                  <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                    {waiting.map((r) => (
                      <li key={r.booking_id} className="flex items-center gap-3 px-3 py-2">
                        <span className="w-6 text-center text-sm font-semibold text-amber-700">#{r.position}</span>
                        <Avatar name={r.name} src={r.photo} size={32} />
                        <span className="flex-1 font-medium truncate">{r.name}</span>
                        <Button size="sm" variant="secondary" onClick={() => toggle(r)} disabled={busy === r.booking_id}>Check in</Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!canWaive && <p className="text-xs text-muted">Tap a person to check them in. Tap again to undo.</p>}
            </section>
          )}

          {tab === "scores" && (
            <section className="space-y-3" data-testid="kiosk-scores">
              {!workout ? (
                <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">No workout is set for {current.programName} on this day.</p>
              ) : scored.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">Nothing in today&apos;s workout is scored.</p>
              ) : (
                <>
                  <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
                    {scored.map(({ s, i }) => (
                      <button key={i} type="button" onClick={() => setPart(i)} data-kiosk-part={i} aria-pressed={partIdx === i}
                        className={cn("shrink-0 rounded-full border px-4 h-11 text-sm font-semibold", partIdx === i ? "border-brand bg-brand text-white" : "border-line bg-surface")}>
                        {sectionLabel(s)}{formatLine(s) ? ` · ${formatLine(s)}` : ""}
                      </button>
                    ))}
                  </div>
                  {partIdx != null && <p className="text-sm text-muted">{doneCount} of {scoreRows.length} scored. Tap a name to add or change a score.</p>}
                  {scoreRows.length === 0 && <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">Nobody in this class yet.</p>}
                  <ul className="grid sm:grid-cols-2 gap-2">
                    {partIdx != null && scoreRows.map((r) => {
                      const sc = scoreOf(r.person_id, partIdx);
                      return (
                        <li key={r.booking_id}>
                          <button type="button" onClick={() => setScoring(r)} data-kiosk-score={r.person_id}
                            className={cn("w-full flex items-center gap-3 rounded-xl border bg-surface px-3 min-h-[60px] text-left", sc ? "border-line" : "border-brand/40")}>
                            <Avatar name={r.name} src={r.photo} size={36} />
                            <span className="flex-1 min-w-0">
                              <span className="block font-semibold truncate">{r.name}</span>
                              {r.status !== "attended" && <span className="block text-xs text-muted">Not checked in</span>}
                            </span>
                            {sc ? (
                              <span className="text-right shrink-0">
                                <span className="block font-bold text-lg leading-tight" data-score-display>{sc.display}</span>
                                <span className="block text-xs text-muted">{sc.is_pr && <Trophy size={12} className="inline mr-1 text-amber-600" />}{workout.sections[partIdx]?.score !== "load" ? levelOptions(names).find((d) => d.key === sc.division)?.label : sc.is_pr ? "PR" : ""}</span>
                              </span>
                            ) : <span className="shrink-0 rounded-lg bg-brand-soft text-brand-strong px-3 h-10 grid place-items-center text-sm font-semibold">Add score</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          )}

          {tab === "prs" && <PrsTab people={[...here, ...notYet, ...waiting]} todayLift={workout?.sections.find((x) => x.lift)?.lift ?? null} />}

          {tab === "workout" && (
            <section data-testid="kiosk-workout">
              {workout ? (
                <>
                  {workout.title && <h2 className="text-xl font-semibold mb-2">{workout.title}</h2>}
                  <WorkoutView sections={workout.sections} notes={workout.notes} names={names} big wideLevels />
                </>
              ) : <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">No workout is set for {current.programName} on this day.</p>}
            </section>
          )}
        </main>
      ) : (
        <main className="flex-1 grid place-items-center p-8 text-center text-muted">
          <div><ClipboardList size={40} className="mx-auto mb-3" /><p>No classes on this day.</p></div>
        </main>
      )}

      {selected && (
        <Sheet open={adding} onClose={() => setAdding(false)} title="Add someone to this class">
          <AddPerson sessionId={selected} extraParams={{ s: selected, d: day }} onDone={() => { setAdding(false); router.refresh(); }} />
        </Sheet>
      )}
      {workout && partIdx != null && scoring && (
        <Sheet open onClose={() => setScoring(null)} title={`${scoring.first_name}: ${sectionLabel(workout.sections[partIdx])}`}>
          <div className="space-y-3" data-testid="kiosk-score-sheet">
            {formatLine(workout.sections[partIdx]) && <p className="text-sm text-muted">{formatLine(workout.sections[partIdx])}</p>}
            <ScoreLogger key={`${scoring.person_id}-${partIdx}`} workoutId={workout.id} section={partIdx} score={workout.sections[partIdx].score}
              personId={scoring.person_id} mine={scoreOf(scoring.person_id, partIdx)} canLog who={scoring.first_name} names={names}
              onSaved={(r) => { router.refresh(); if (!r.pr) setScoring(null); }} />
          </div>
        </Sheet>
      )}
    </div>
  );
}

type Person = { person_id: string; name: string; first_name: string; photo: string | null };

/** PRs & %: pick anyone in the class (or search the gym), see their best lifts, and work out percentages of a max. */
function PrsTab({ people, todayLift }: { people: Person[]; todayLift: string | null }) {
  const [who, setWho] = useState<Person | null>(people.length === 1 ? people[0] : null);
  const [data, setData] = useState<{ best: KioskPr[]; maxes: Record<string, number> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lift, setLift] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Person[]>([]);
  const [pending, start] = useTransition();

  const pick = (p: Person) => {
    setWho(p); setData(null); setErr(null); setQ(""); setHits([]);
    start(async () => {
      const r = await kioskPrs(p.person_id);
      if ("error" in r) setErr(r.error);
      else { setData(r); setLift(todayLift && r.maxes[todayLift] ? todayLift : Object.keys(r.maxes)[0] ?? todayLift); }
    });
  };
  // first person picked automatically when the class has just one
  const first = useRef(false);
  useEffect(() => { if (!first.current && who && !data) { first.current = true; pick(who); } });
  useEffect(() => {
    const h = setTimeout(async () => {
      if (q.trim().length < 2) { setHits([]); return; }
      const r = await searchPeople(q);
      setHits(r.map((x) => ({ person_id: x.id, name: `${x.first_name} ${x.last_name}`.trim(), first_name: x.first_name, photo: x.photo_url })));
    }, 200);
    return () => clearTimeout(h);
  }, [q]);

  const lifts = data ? [...new Set(data.best.map((b) => b.lift))] : [];
  return (
    <section className="space-y-4" data-testid="kiosk-prs">
      <div className="space-y-2">
        {people.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {people.map((p) => (
              <button key={p.person_id} type="button" onClick={() => pick(p)} data-pr-person={p.person_id} aria-pressed={who?.person_id === p.person_id}
                className={cn("flex items-center gap-2 rounded-full border pl-1 pr-3.5 h-11 text-sm font-medium", who?.person_id === p.person_id ? "border-brand bg-brand text-white" : "border-line bg-surface")}>
                <Avatar name={p.name} src={p.photo} size={32} />{p.name}
              </button>
            ))}
          </div>
        )}
        <div className="relative max-w-md">
          <Search size={16} className="absolute left-3 top-3.5 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Someone else? Search by name" aria-label="Search members"
            className="h-11 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-base" data-testid="pr-search" />
          {hits.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full rounded-xl border border-line bg-surface shadow-[var(--shadow-float)] divide-y divide-line">
              {hits.slice(0, 6).map((h) => (
                <li key={h.person_id}><button type="button" onClick={() => pick(h)} className="w-full flex items-center gap-3 px-3 py-2 text-left"><Avatar name={h.name} src={h.photo} size={30} /><span className="font-medium">{h.name}</span></button></li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {!who && <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">Tap a name to see their PRs.</p>}
      {who && pending && <p className="flex items-center gap-2 text-muted"><Loader2 size={16} className="animate-spin" />Loading {who.first_name}&apos;s PRs…</p>}
      {err && <p className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-red-900">{err}</p>}
      {who && data && (
        <div className="grid lg:grid-cols-[1fr_380px] gap-4 items-start">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">{who.name}&apos;s PRs</h2>
            {lifts.length === 0 && <p className="rounded-xl border border-dashed border-line p-5 text-center text-muted">No lifts logged yet. Type their max in the calculator to get percentages.</p>}
            <ul className="grid sm:grid-cols-2 gap-2" data-testid="pr-list">
              {lifts.map((k) => {
                const rows = data.best.filter((b) => b.lift === k);
                const one = rows.find((r) => r.reps === 1);
                return (
                  <li key={k}>
                    <button type="button" onClick={() => setLift(k)} data-pr-lift={k} aria-pressed={lift === k}
                      className={cn("w-full rounded-xl border bg-surface px-3.5 py-2.5 text-left", lift === k ? "border-brand ring-1 ring-brand" : "border-line")}>
                      <span className="flex items-baseline gap-2">
                        <span className="font-semibold flex-1 truncate">{rows[0].label}{k === todayLift && <span className="ml-1.5 text-xs font-semibold text-brand-strong">Today</span>}</span>
                        {one && <span className="text-xl font-bold tabular-nums" data-pr-max>{+one.weight.toFixed(1)} lb</span>}
                      </span>
                      <span className="block text-xs text-muted truncate">
                        {rows.filter((r) => r.reps !== 1).map((r) => `${r.reps}RM ${+r.weight.toFixed(1)}`).join(" · ") || (one ? `Set ${fmtYmd(one.on_date, { month: "short", day: "numeric", year: "2-digit" })}` : "")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <h2 className="font-semibold mb-3">Percentages</h2>
            <PercentCalc key={`${who.person_id}-${lift}`} maxes={data.maxes} initial={lift ?? undefined} />
          </div>
        </div>
      )}
    </section>
  );
}
