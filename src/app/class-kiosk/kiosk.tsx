"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/theme";
import { buzz } from "@/components/phone-helpers";
import { WaiverFix, useResumeAfterWaiver } from "@/components/roster";
import { checkIn, undoCheckIn, searchPeople, bookClass, type BookResult } from "@/lib/booking-actions";
import { logScore, deleteScore } from "@/lib/workout-actions";
import { kioskPrs, type KioskPr } from "./actions";
import { sectionLabel, formatLine, levelOptions, cappedParts, liftLabel, LIFTS, type LevelNames, type Section, type ScoreType } from "@/lib/workouts";
import { fmtYmd, addDays } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { RosterRow } from "@/lib/roster";
import { Check, ChevronLeft, ChevronRight, LogOut, RefreshCw, Trophy, UserPlus, UserCheck, Gauge, Loader2, CheckCheck, Search, X, Delete, Sparkles, ArrowRight } from "lucide-react";

export type KioskClass = {
  id: string; name: string; starts_at: string; ends_at: string; program: string; programName: string;
  booked: number; here: number; capacity: number; coach: string; mine: boolean;
};
export type KioskScore = { id: string; person_id: string; section: number; display: string; division: string; note: string | null; is_pr: boolean; prev_display: string | null };
export type KioskMode = "in" | "score" | "pr";
type Msg = BookResult & { pid?: string; act?: "book" | "checkin" | "walkin" };
type Person = { person_id: string; name: string; first_name: string; photo: string | null };
type Panel = { kind: "score"; pid: string } | { kind: "pr"; person: Person | null } | { kind: "add" } | null;

const FLAG: Record<string, string> = {
  red: "bg-red-500/15 text-[#fca5a5]", yellow: "bg-amber-400/15 text-[#fde68a]", green: "bg-emerald-400/15 text-[#a7f3d0]",
  blue: "bg-sky-400/15 text-[#bae6fd]", violet: "bg-violet-400/15 text-[#ddd6fe]", gray: "bg-white/10 text-white/70",
};
const PCT_STEPS = [40, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100];
const round5 = (n: number) => Math.round(n / 5) * 5;
/** Best 1-rep max for a lift; if only heavier-rep sets exist, an estimate (Epley) marked as such. */
function maxOf(prs: KioskPr[] | undefined | null, lift: string | null): { w: number; est: boolean } | null {
  if (!prs || !lift) return null;
  const mine = prs.filter((p) => p.lift === lift);
  const one = mine.find((p) => p.reps === 1);
  if (one) return { w: one.weight, est: false };
  const ests = mine.filter((p) => p.reps <= 10).map((p) => p.weight * (1 + p.reps / 30));
  return ests.length ? { w: round5(Math.max(...ests)), est: true } : null;
}

/**
 * Coach kiosk: the class as a wall of athletes. The dock at the bottom picks what a tap does:
 * Check in (tap = in, tap twice = undo), Scores (tap = number pad, Save & next walks the class),
 * PRs (every tile shows that athlete's max and working weight for today's lift; tap = their PR card).
 */
export function CoachKiosk({ gymName, logo, tz, day, today, classes, selected, rows, workout, scores, prs, todayLift, pcts, initialMode, names, exitHref }: {
  gymName: string; logo: string | null; tz: string; day: string; today: string;
  classes: KioskClass[]; selected: string | null; rows: RosterRow[];
  workout: { id: string; title: string | null; sections: Section[] } | null;
  scores: KioskScore[]; prs: Record<string, KioskPr[]>; todayLift: string | null; pcts: number[]; initialMode: KioskMode;
  names: LevelNames; canWaive: boolean; exitHref: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<KioskMode>(initialMode);
  const [panel, setPanel] = useState<Panel>(null);
  const [clock, setClock] = useState("");
  const [nowMs, setNowMs] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [arm, setArm] = useState<string | null>(null);
  const [opt, setOpt] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg | null>(null);
  const [toast, setToast] = useState<{ text: string; pr?: boolean } | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  const [, start] = useTransition();
  const panelOpen = useRef(false);
  useEffect(() => { panelOpen.current = !!panel; }, [panel]);

  const scored = (workout?.sections ?? []).map((s, i) => ({ s, i })).filter(({ s }) => s.score !== "none");
  const [part, setPart] = useState<number | null>(null);
  const partIdx = part != null && scored.some((p) => p.i === part) ? part : scored[scored.length - 1]?.i ?? null;
  const liftsWithData = [...new Set(Object.values(prs).flat().map((p) => p.lift))];
  const [lift, setLift] = useState<string | null>(todayLift ?? liftsWithData[0] ?? "back_squat");
  const [pct, setPct] = useState<number>(pcts[0] ?? 100);
  const current = classes.find((c) => c.id === selected) ?? null;
  const fmt = (at: string) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });

  useEffect(() => {
    const t = () => { setClock(new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })); setNowMs(new Date().getTime()); };
    t(); const i = setInterval(t, 10000); return () => clearInterval(i);
  }, [tz]);
  // keep the roster fresh (phones booking, other coaches checking in), never under an open panel
  useEffect(() => {
    const i = setInterval(() => { if (!panelOpen.current && document.visibilityState === "visible") router.refresh(); }, 30000);
    return () => clearInterval(i);
  }, [router]);
  useEffect(() => { document.querySelector("[data-kiosk-class][aria-current=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, []);
  useEffect(() => { if (!toast) return; const h = setTimeout(() => setToast(null), toast.pr ? 3500 : 2200); return () => clearTimeout(h); }, [toast]);
  useEffect(() => { if (!arm) return; const h = setTimeout(() => setArm(null), 2500); return () => clearTimeout(h); }, [arm]);
  // 1 / 2 / 3 switch the dock from a keyboard
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (panelOpen.current || (e.target as HTMLElement)?.closest?.("input,textarea,select")) return;
      if (e.key === "1") setMode("in"); else if (e.key === "2") setMode("score"); else if (e.key === "3") setMode("pr");
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);

  const statusOf = (r: RosterRow) => opt[r.booking_id] ?? r.status;
  const active = rows.filter((r) => ["booked", "attended", "no_show"].includes(r.status));
  const waiting = rows.filter((r) => r.status === "waitlisted");
  const here = active.filter((r) => statusOf(r) === "attended");
  const notYet = active.filter((r) => statusOf(r) !== "attended");
  const scoreOf = (pid: string, section: number) => scores.find((s) => s.person_id === pid && s.section === section) ?? null;
  // scoring walks people who are here first, then anyone else booked
  const order = [...here, ...notYet];
  const doneCount = partIdx == null ? 0 : order.filter((r) => scoreOf(r.person_id, partIdx)).length;
  const nextAfter = (pid: string) => {
    if (partIdx == null) return null;
    const i = order.findIndex((r) => r.person_id === pid);
    const rest = [...order.slice(i + 1), ...order.slice(0, Math.max(i, 0))];
    return rest.find((r) => !scoreOf(r.person_id, partIdx)) ?? null;
  };

  const started = !!current && nowMs > 0 && new Date(current.starts_at).getTime() - 15 * 60000 < nowMs;
  useResumeAfterWaiver(selected, started, (m) => { setMsg(m); router.refresh(); });
  const go = (q: Record<string, string>) => router.push(`/class-kiosk?${new URLSearchParams({ d: day, ...q })}`);

  const setStatus = (id: string, st: string | null) => setOpt((o) => { const n = { ...o }; if (st) n[id] = st; else delete n[id]; return n; });
  const toggle = (r: RosterRow) => {
    if (busy === r.booking_id) return;
    const inNow = statusOf(r) === "attended";
    // undo needs a second tap, so a stray tap never un-checks someone
    if (inNow && arm !== r.booking_id) { setArm(r.booking_id); return; }
    setArm(null); setBusy(r.booking_id); setMsg(null);
    setStatus(r.booking_id, inNow ? "booked" : "attended");
    if (!inNow) buzz();
    start(async () => {
      const res = inNow ? await undoCheckIn(r.booking_id) : await checkIn(r.person_id, selected, "coach");
      if (!res.ok) { setStatus(r.booking_id, null); setMsg({ ...res, pid: r.person_id, act: "checkin" }); }
      setBusy(null); router.refresh();
      setTimeout(() => setStatus(r.booking_id, null), 4000);
    });
  };
  const checkAll = () => {
    if (!selected || allBusy) return;
    setAllBusy(true); setMsg(null);
    const list = notYet;
    for (const r of list) setStatus(r.booking_id, "attended");
    start(async () => {
      for (const r of list) {
        const res = await checkIn(r.person_id, selected, "coach");
        if (!res.ok) { setStatus(r.booking_id, null); setMsg({ ...res, message: `${r.first_name}: ${res.message}`, pid: r.person_id, act: "checkin" }); }
      }
      buzz(); setAllBusy(false); router.refresh();
      setTimeout(() => setOpt({}), 4000);
    });
  };
  const tap = (r: RosterRow) => {
    if (mode === "in") toggle(r);
    else if (mode === "score") { if (partIdx != null) setPanel({ kind: "score", pid: r.person_id }); }
    else setPanel({ kind: "pr", person: { person_id: r.person_id, name: r.name, first_name: r.first_name, photo: r.photo } });
  };

  // "Starts in 12 min" / "Live · 23 min in" / "Finished"
  let timeState: { label: string; live?: boolean } | null = null;
  if (current && nowMs) {
    const st = new Date(current.starts_at).getTime(), en = new Date(current.ends_at).getTime();
    if (nowMs < st) { const m = Math.round((st - nowMs) / 60000); timeState = { label: m >= 90 ? `Starts at ${fmt(current.starts_at)}` : `Starts in ${m} min` }; }
    else if (nowMs <= en) timeState = { label: `Live · ${Math.max(1, Math.round((nowMs - st) / 60000))} min in`, live: true };
    else timeState = { label: "Finished" };
  }
  const ring = active.length ? here.length / active.length : 0;
  const scoringPart = partIdx != null ? workout?.sections[partIdx] ?? null : null;
  const scorePerson = panel?.kind === "score" ? active.find((x) => x.person_id === panel.pid) ?? null : null;

  return (
    <div className="app-dark kiosk min-h-dvh text-ink flex flex-col pb-32" data-testid="class-kiosk"
      style={{ background: "radial-gradient(1100px 520px at 12% -8%, color-mix(in oklab, var(--brand) 26%, transparent), transparent 70%), radial-gradient(900px 600px at 110% 110%, color-mix(in oklab, #10b981 10%, transparent), transparent 70%), #08080a" }}>
      <style>{KIOSK_CSS}</style>

      {/* top bar */}
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-black/40 border-b border-white/[0.06]">
        <div className="flex items-center gap-3 px-4 sm:px-6 h-16">
          <Logo name={gymName} logo={logo} size={34} />
          <div className="min-w-0 hidden sm:block">
            <p className="truncate font-semibold leading-tight">{gymName}</p>
            <p className="text-xs uppercase tracking-[0.18em] text-white/45 leading-tight">Coach kiosk</p>
          </div>
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <button type="button" onClick={() => go({ d: addDays(day, -1) })} disabled={day <= addDays(today, -7)} className="h-11 w-11 grid place-items-center rounded-full hover:bg-white/10 disabled:opacity-30" aria-label="Day before"><ChevronLeft size={20} /></button>
            <span className="text-sm font-medium whitespace-nowrap min-w-14 text-center" data-testid="kiosk-day">{day === today ? "Today" : fmtYmd(day)}</span>
            {day < today && <button type="button" onClick={() => go({ d: addDays(day, 1) })} className="h-11 w-11 grid place-items-center rounded-full hover:bg-white/10" aria-label="Next day"><ChevronRight size={20} /></button>}
            <span className="ml-3 hidden md:inline text-3xl font-semibold tabular-nums tracking-tight text-white/90">{clock}</span>
            <button type="button" onClick={() => router.refresh()} className="ml-2 h-11 w-11 grid place-items-center rounded-full text-white/60 hover:bg-white/10" aria-label="Refresh" title="Refresh"><RefreshCw size={18} /></button>
            <Link href={exitHref} className="h-11 w-11 grid place-items-center rounded-full text-white/60 hover:bg-white/10" aria-label="Exit kiosk" title="Exit kiosk"><LogOut size={18} /></Link>
          </div>
        </div>
        {/* the day's classes */}
        <nav className="flex gap-2 overflow-x-auto px-4 sm:px-6 pb-3 [scrollbar-width:none]" data-testid="kiosk-classes" aria-label="Classes">
          {classes.length === 0 && <p className="text-sm text-white/50 py-2">No classes on this day.</p>}
          {classes.map((c) => {
            const on = c.id === selected;
            const st = new Date(c.starts_at).getTime(), en = new Date(c.ends_at).getTime();
            const past = nowMs > 0 && en < nowMs;
            const live = nowMs > 0 && st <= nowMs && nowMs <= en;
            return (
              <button key={c.id} type="button" onClick={() => go({ s: c.id })} data-kiosk-class={c.id} aria-current={on ? "true" : undefined}
                className={cn("relative shrink-0 rounded-2xl px-4 py-2 text-left min-w-[124px] border transition",
                  on ? "border-transparent bg-brand text-white shadow-[0_8px_30px_-8px_var(--brand)]" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.08]", !on && past && "opacity-50")}>
                <span className="flex items-center gap-1.5 text-base font-semibold leading-tight">
                  {live && <span className="kiosk-live h-2 w-2 rounded-full bg-red-500" aria-label="Live" />}{fmt(c.starts_at)}
                </span>
                <span className={cn("block text-xs leading-tight truncate max-w-[150px]", on ? "text-white/85" : "text-white/50")}>{c.name}{c.mine ? " · You" : ""}</span>
                <span className="mt-1.5 block h-1 rounded-full bg-white/15 overflow-hidden"><span className={cn("block h-full rounded-full", on ? "bg-[#fff]" : "bg-emerald-400")} style={{ width: `${c.booked ? Math.min(100, (c.here / c.booked) * 100) : 0}%` }} /></span>
              </button>
            );
          })}
        </nav>
      </header>

      {current ? (
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
          {/* hero: class, time state, here ring */}
          <div className="flex items-center gap-5">
            <div className="min-w-0 flex-1">
              {timeState && (
                <p className={cn("inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider", timeState.live ? "bg-red-500/15 text-[#fca5a5]" : "bg-white/[0.07] text-white/60")} data-testid="kiosk-time">
                  {timeState.live && <span className="kiosk-live h-1.5 w-1.5 rounded-full bg-red-400" />}{timeState.label}
                </p>
              )}
              <h1 className="mt-2 text-[28px] sm:text-5xl font-semibold tracking-tight leading-tight sm:leading-none">{current.name} <span className="text-white/35 whitespace-nowrap">{fmt(current.starts_at)}</span></h1>
              <p className="mt-2 text-white/55">{current.coach ? `Coach ${current.coach}` : "No coach"}{waiting.length ? ` · ${waiting.length} on the waitlist` : ""}</p>
            </div>
            <Ring value={ring} here={here.length} total={active.length} />
          </div>

          {msg && !msg.ok && (
            <div className="rounded-2xl bg-red-500/10 border border-red-400/30 px-4 py-3 text-[#fee2e2] flex items-start gap-3" role="alert" data-testid="kiosk-msg">
              <span className="flex-1">{msg.message}<WaiverFix res={msg} personId={msg.pid ?? null} act={msg.act ?? "checkin"} extra={selected ? { s: selected, d: day } : {}} /></span>
              <button type="button" onClick={() => setMsg(null)} aria-label="Dismiss" className="text-[#fecaca]/70"><X size={18} /></button>
            </div>
          )}

          {/* lens bar: changes with the dock */}
          <div className="min-h-12 flex flex-wrap items-center gap-2" data-testid="kiosk-lens">
            {mode === "in" && <>
              <LensButton onClick={() => setPanel({ kind: "add" })} testId="kiosk-add"><UserPlus size={18} />Add walk-ins</LensButton>
              {notYet.length > 1 && <LensButton onClick={checkAll} disabled={allBusy} testId="kiosk-check-all">{allBusy ? <Loader2 size={18} className="animate-spin" /> : <CheckCheck size={18} />}Check in all {notYet.length}</LensButton>}
              <p className="text-sm text-white/45 ml-auto hidden sm:block">Tap someone to check them in. Tap twice to undo.</p>
            </>}
            {mode === "score" && (!workout || !scored.length ? (
              <p className="text-white/55">{!workout ? `No workout is set for ${current.programName} on this day.` : "Nothing in today's workout is scored."}</p>
            ) : <>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] -mx-1 px-1 max-w-full">
                {scored.map(({ s, i }) => (
                  <button key={i} type="button" onClick={() => setPart(i)} data-kiosk-part={i} aria-pressed={partIdx === i}
                    className={cn("shrink-0 rounded-full px-4 h-11 text-sm font-semibold border transition", partIdx === i ? "bg-[#fff] text-black border-white" : "border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/[0.08]")}>
                    {sectionLabel(s)}{formatLine(s) ? <span className={partIdx === i ? "text-black/55" : "text-white/45"}> · {formatLine(s)}</span> : ""}
                  </button>
                ))}
              </div>
              <div className="ml-auto flex items-center gap-3 text-sm text-white/60" data-testid="kiosk-score-progress">
                <span className="tabular-nums"><b className="text-white">{doneCount}</b> / {order.length} scored</span>
                <span className="h-1.5 w-28 rounded-full bg-white/10 overflow-hidden"><span className="block h-full bg-emerald-400 rounded-full transition-[width] duration-500" style={{ width: `${order.length ? (doneCount / order.length) * 100 : 0}%` }} /></span>
              </div>
            </>)}
            {mode === "pr" && <>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] -mx-1 px-1 max-w-full">
                {[...new Set([todayLift, ...liftsWithData, ...LIFTS.map((l) => l.key)].filter(Boolean) as string[])].map((k) => (
                  <button key={k} type="button" onClick={() => setLift(k)} data-lens-lift={k} aria-pressed={lift === k}
                    className={cn("shrink-0 rounded-full px-4 h-11 text-sm font-semibold border transition", lift === k ? "bg-[#fff] text-black border-white" : "border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/[0.08]", !liftsWithData.includes(k) && k !== todayLift && lift !== k && "opacity-50")}>
                    {liftLabel(k)}{k === todayLift && <span className={cn("ml-1.5 text-[10px] uppercase tracking-wider", lift === k ? "text-brand" : "text-brand-strong")}>Today</span>}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] max-w-full">
                {[...new Set([...pcts, 60, 70, 75, 80, 85, 90, 100])].sort((a, b) => a - b).map((p) => (
                  <button key={p} type="button" onClick={() => setPct(p)} data-lens-pct={p} aria-pressed={pct === p}
                    className={cn("shrink-0 rounded-xl h-10 min-w-12 px-2.5 text-sm font-semibold tabular-nums border transition",
                      pct === p ? "bg-brand text-white border-transparent" : pcts.includes(p) ? "border-brand/60 text-brand-strong bg-brand/10" : "border-white/10 text-white/60 bg-white/[0.03]")}>
                    {p === 100 ? "Max" : `${p}%`}
                  </button>
                ))}
              </div>
              <LensButton onClick={() => setPanel({ kind: "pr", person: null })} testId="pr-find" className="ml-auto"><Search size={17} />Find anyone</LensButton>
            </>}
          </div>

          {/* the athletes */}
          {active.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-white/15 p-10 text-center text-white/55">
              <p className="text-lg">Nobody booked yet.</p>
              <button type="button" onClick={() => setPanel({ kind: "add" })} className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#fff] text-black px-5 h-12 font-semibold"><UserPlus size={18} />Add walk-ins</button>
            </div>
          ) : (
            <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3" data-testid="kiosk-roster">
              {active.map((r) => {
                const inn = statusOf(r) === "attended";
                const sc = mode === "score" && partIdx != null ? scoreOf(r.person_id, partIdx) : null;
                const mx = mode === "pr" ? maxOf(prs[r.person_id], lift) : null;
                const dim = mode !== "in" && !inn;
                return (
                  <li key={r.booking_id}>
                    <button type="button" onClick={() => tap(r)} disabled={mode === "in" && busy === r.booking_id}
                      data-kiosk-person={r.person_id} data-here={inn ? "1" : "0"} data-arming={arm === r.booking_id ? "1" : undefined}
                      aria-pressed={mode === "in" ? inn : undefined}
                      className={cn("kiosk-tile relative w-full h-full min-h-[176px] rounded-3xl p-4 flex flex-col items-center text-center border transition-all duration-300 active:scale-[0.97]",
                        mode === "in" && inn ? "kiosk-in border-emerald-400/60 bg-emerald-400/[0.09]" : "border-white/[0.08] bg-white/[0.035] hover:bg-white/[0.06]",
                        arm === r.booking_id && "border-[#fcd34d]/70 bg-[#fcd34d]/[0.08]", dim && "opacity-55")}>
                      <span className="relative">
                        <span className={cn("absolute -inset-1 rounded-full transition", mode === "in" && inn ? "ring-2 ring-emerald-400 shadow-[0_0_24px_-2px_rgb(16_185_129/0.7)]" : "ring-1 ring-white/10")} />
                        <BigAvatar name={r.name} src={r.photo} />
                        {mode === "in" && inn && <span className="kiosk-pop absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-emerald-400 text-black grid place-items-center ring-4 ring-[#0d0f0e]"><Check size={16} strokeWidth={3.5} /></span>}
                      </span>
                      <span className="mt-3 font-semibold leading-tight line-clamp-2 break-words text-[15px]">{r.name}</span>
                      {r.flags.length > 0 && (
                        <span className="mt-1.5 flex flex-wrap justify-center gap-1">
                          {r.flags.slice(0, 2).map((f) => <span key={f.label} className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium leading-4", FLAG[f.tone] ?? FLAG.gray)}>{f.label}</span>)}
                        </span>
                      )}
                      <span className="mt-auto pt-3 w-full">
                        {mode === "in" && (busy === r.booking_id ? <Loader2 size={18} className="mx-auto animate-spin text-white/50" />
                          : arm === r.booking_id ? <span className="text-xs font-semibold text-[#fde68a]">Tap again to undo</span>
                          : inn ? <span className="text-xs font-semibold uppercase tracking-wider text-[#6ee7b7]">Checked in</span>
                          : <span className="text-xs text-white/40">Tap to check in</span>)}
                        {mode === "score" && (sc ? (
                          <span className="block">
                            <span className="block text-2xl font-bold tabular-nums tracking-tight" data-score-display>{sc.display}</span>
                            <span className="flex items-center justify-center gap-1 text-[11px] text-white/50">{sc.is_pr && <span className="inline-flex items-center gap-0.5 text-[#fcd34d] font-semibold"><Trophy size={11} />PR</span>}{scoringPart?.score !== "load" && levelOptions(names).find((d) => d.key === sc.division)?.label}</span>
                          </span>
                        ) : <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/25 px-3 h-8 text-xs font-semibold text-white/70">+ Score</span>)}
                        {mode === "pr" && (mx ? (
                          <span className="block" data-pr-tile>
                            <span className="block text-2xl font-bold tabular-nums tracking-tight">{mx.est ? "≈" : ""}{+mx.w.toFixed(1)}<span className="text-sm font-medium text-white/45"> lb</span></span>
                            {pct !== 100 && <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-brand/15 text-brand-strong px-2.5 py-0.5 text-xs font-bold tabular-nums">{pct}% · {round5((mx.w * pct) / 100)}</span>}
                          </span>
                        ) : <span className="text-xs text-white/35">No {liftLabel(lift).toLowerCase() || "lift"} yet</span>)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {mode === "in" && waiting.length > 0 && (
            <section>
              <h2 className="text-xs uppercase tracking-[0.18em] text-white/45 mb-2">Waitlist</h2>
              <ul className="flex flex-wrap gap-2">
                {waiting.map((r) => (
                  <li key={r.booking_id} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] pl-1 pr-1 h-12">
                    <span className="w-6 text-center text-xs font-bold text-[#fcd34d]">#{r.position}</span>
                    <BigAvatar name={r.name} src={r.photo} size={32} />
                    <span className="font-medium px-1">{r.name}</span>
                    <button type="button" onClick={() => toggle(r)} disabled={busy === r.booking_id} className="h-10 rounded-full bg-[#fff] text-black px-4 text-sm font-semibold">Check in</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </main>
      ) : (
        <main className="flex-1 grid place-items-center p-8 text-center text-white/55"><p className="text-lg">No classes on this day.</p></main>
      )}

      {/* the dock */}
      {current && (
        <nav className="fixed bottom-0 inset-x-0 z-30 flex justify-center px-3 pb-[max(14px,env(safe-area-inset-bottom))] pointer-events-none" aria-label="What a tap does">
          <div className="pointer-events-auto relative grid grid-cols-3 w-full max-w-[560px] rounded-[28px] border border-white/10 bg-[#141417]/85 backdrop-blur-2xl p-1.5 shadow-[0_20px_60px_-15px_rgb(0_0_0/0.9)]" role="tablist">
            <span aria-hidden className="absolute top-1.5 bottom-1.5 left-1.5 rounded-[22px] bg-brand shadow-[0_8px_28px_-6px_var(--brand)] transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]"
              style={{ width: "calc((100% - 12px) / 3)", transform: `translateX(${["in", "score", "pr"].indexOf(mode) * 100}%)` }} />
            {([
              ["in", "Check in", UserCheck, `${here.length}/${active.length} here`],
              ["score", "Scores", Trophy, scored.length ? `${doneCount}/${order.length} scored` : "No scores today"],
              ["pr", "PRs", Gauge, lift ? liftLabel(lift) : ""],
            ] as const).map(([k, label, Icon, badge]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)} data-kiosk-mode={k}
                className={cn("relative z-10 h-16 rounded-[22px] flex flex-col items-center justify-center gap-0.5 transition-colors", mode === k ? "text-white" : "text-white/55 hover:text-white/80")}>
                <span className="flex items-center gap-2 text-base font-semibold"><Icon size={20} aria-hidden />{label}</span>
                <span className={cn("text-[11px] tabular-nums leading-none truncate max-w-full px-1", mode === k ? "text-white/80" : "text-white/40")}>{badge}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {toast && (
        <div className={cn("kiosk-toast fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 h-12 flex items-center gap-2 font-semibold shadow-2xl whitespace-nowrap", toast.pr ? "bg-gradient-to-r from-[#fcd34d] to-[#fef08a] text-black" : "bg-[#fff] text-black")} role="status" data-testid="kiosk-toast">
          {toast.pr ? <Trophy size={18} /> : <Check size={18} />}{toast.text}
        </div>
      )}

      {/* side panel (bottom sheet on phones) */}
      {panel && (
        <div className="fixed inset-0 z-40" role="dialog" aria-modal="true">
          <button type="button" className="kiosk-fade absolute inset-0 bg-black/60 backdrop-blur-sm" aria-label="Close" onClick={() => setPanel(null)} />
          <div className="kiosk-panel absolute inset-x-0 bottom-0 max-h-[92dvh] md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[440px] overflow-y-auto rounded-t-3xl md:rounded-none md:rounded-l-3xl bg-[#121214] border-t md:border-t-0 md:border-l border-white/10 shadow-2xl">
            {panel.kind === "score" && workout && partIdx != null && scorePerson && (
              <ScorePad key={`${scorePerson.person_id}-${partIdx}`} person={scorePerson} section={workout.sections[partIdx]} sectionIdx={partIdx} workoutId={workout.id}
                existing={scoreOf(scorePerson.person_id, partIdx)} names={names} next={nextAfter(scorePerson.person_id)} onClose={() => setPanel(null)}
                onSaved={(res, goNext) => {
                  const who = scorePerson;
                  router.refresh();
                  setToast(res.pr ? { text: `New PR for ${who.first_name}! ${res.display}`, pr: true } : { text: `${who.first_name}: ${res.display}` });
                  if (!goNext) { setPanel(null); return; }
                  const n = nextAfter(who.person_id);
                  if (n) setPanel({ kind: "score", pid: n.person_id });
                  else { setPanel(null); if (!res.pr) setToast({ text: "Everyone's scored. Nice work!" }); }
                }} />
            )}
            {panel.kind === "pr" && <PrCard key={panel.person?.person_id ?? "find"} person={panel.person} known={panel.person ? prs[panel.person.person_id] : undefined} lift={lift} todayLift={todayLift} pcts={pcts}
              onPick={(p) => setPanel({ kind: "pr", person: p })} onClose={() => setPanel(null)} />}
            {panel.kind === "add" && selected && (
              <WalkIns sessionId={selected} extra={{ s: selected, d: day }} inClass={new Map(rows.map((r) => [r.person_id, statusOf(r)]))}
                onAdded={() => router.refresh()} onClose={() => setPanel(null)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type Hit = { id: string; name: string; photo: string | null; status: string };
type Added = { id: string; name: string; photo: string | null; state: "busy" | "in" | "error"; res?: BookResult };

/**
 * Walk-ins: type a name, press Enter (or tap the name) and they're booked AND checked in, since they're standing
 * right there. The box clears and stays open for the next one; close it when everyone's in.
 */
function WalkIns({ sessionId, extra, inClass, onAdded, onClose }: {
  sessionId: string; extra: Record<string, string>; inClass: Map<string, string>; onAdded: () => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; list: Hit[] }>({ q: "", list: [] });
  const [sel, setSel] = useState(0);
  const [added, setAdded] = useState<Added[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const toHits = (r: Awaited<ReturnType<typeof searchPeople>>): Hit[] =>
    r.map((x) => ({ id: x.id, name: `${x.preferred_name || x.first_name} ${x.last_name}`.trim(), photo: x.photo_url, status: x.status }));

  useEffect(() => {
    const t = q.trim();
    const h = setTimeout(async () => setHits({ q: t, list: t.length >= 2 ? toHits(await searchPeople(t)) : [] }), 150);
    return () => clearTimeout(h);
  }, [q]);

  const add = async (h: Hit) => {
    setQ(""); setHits({ q: "", list: [] }); setSel(0);
    input.current?.focus();
    if (added.some((a) => a.id === h.id && a.state !== "error")) return;
    setAdded((a) => [{ id: h.id, name: h.name, photo: h.photo, state: "busy" }, ...a.filter((x) => x.id !== h.id)]);
    let r: BookResult = { ok: true };
    if (inClass.get(h.id) !== "attended") {
      r = await bookClass(sessionId, h.id, true);          // "already" booked is fine too
      if (r.ok) r = await checkIn(h.id, sessionId, "coach");
    }
    setAdded((a) => a.map((x) => (x.id === h.id ? { ...x, state: r.ok ? "in" : "error", res: r } : x)));
    if (r.ok) buzz();
    onAdded();
  };
  const enter = async () => {
    const t = q.trim();
    if (t.length < 2) return;
    const list = hits.q === t ? hits.list : toHits(await searchPeople(t));
    const h = list[Math.min(sel, list.length - 1)];
    if (h) await add(h);
  };
  const list = hits.list;
  const done = added.filter((a) => a.state === "in").length;

  return (
    <div className="p-5 space-y-4" data-testid="kiosk-walkins">
      <PanelHead title="Add walk-ins" sub={done ? `${done} checked in` : "They're booked and checked in"} onClose={onClose} />
      <div className="relative">
        <Search size={18} className="absolute left-4 top-[18px] text-white/40" />
        <input ref={input} value={q} autoFocus onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Type a name, press Enter" aria-label="Walk-in name"
          data-testid="walkin-search" autoComplete="off" enterKeyHint="go"
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); void enter(); }
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((n) => Math.min(n + 1, Math.max(list.length - 1, 0))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((n) => Math.max(n - 1, 0)); }
            else if (e.key === "Escape") onClose();
          }}
          className="h-14 w-full rounded-2xl border border-white/10 bg-white/[0.04] pl-11 pr-3 text-lg outline-none focus:border-brand" />
      </div>
      {list.length > 0 && (
        <ul className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden divide-y divide-white/[0.06]" data-testid="walkin-hits">
          {list.slice(0, 6).map((h, i) => {
            const there = inClass.get(h.id);
            return (
              <li key={h.id}>
                <button type="button" onClick={() => void add(h)} onMouseEnter={() => setSel(i)} data-walkin-hit={h.id}
                  className={cn("w-full flex items-center gap-3 px-3 py-2.5 text-left", i === sel ? "bg-brand/15" : "hover:bg-white/[0.04]")}>
                  <BigAvatar name={h.name} src={h.photo} size={36} />
                  <span className="flex-1 min-w-0 font-medium truncate">{h.name}</span>
                  {there === "attended" ? <span className="text-xs text-[#6ee7b7]">Already here</span>
                    : there ? <span className="text-xs text-white/50">Booked</span>
                    : h.status === "lead" ? <span className="text-xs text-white/50">Lead</span> : null}
                  {i === sel && <span className="hidden sm:inline text-[11px] rounded-md border border-white/15 px-1.5 py-0.5 text-white/50">Enter</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {q.trim().length >= 2 && hits.q === q.trim() && !list.length && <p className="text-sm text-white/50">No one by that name. Add new people from People first.</p>}

      {added.length > 0 && (
        <ul className="space-y-2" data-testid="walkin-added">
          {added.map((a) => (
            <li key={a.id} data-walkin-added={a.id} data-state={a.state}
              className={cn("kiosk-fade rounded-2xl border px-3 py-2.5", a.state === "in" ? "border-emerald-400/40 bg-emerald-400/[0.08]" : a.state === "error" ? "border-[#f87171]/40 bg-red-500/10" : "border-white/10 bg-white/[0.03]")}>
              <span className="flex items-center gap-3">
                <BigAvatar name={a.name} src={a.photo} size={32} />
                <span className="flex-1 min-w-0 font-medium truncate">{a.name}</span>
                {a.state === "busy" && <Loader2 size={18} className="animate-spin text-white/50" />}
                {a.state === "in" && <span className="kiosk-pop h-7 w-7 rounded-full bg-emerald-400 text-black grid place-items-center"><Check size={16} strokeWidth={3.5} /></span>}
              </span>
              {a.state === "error" && a.res && <p className="mt-1.5 text-sm text-[#fee2e2]">{a.res.message}<WaiverFix res={a.res} personId={a.id} act="walkin" extra={extra} /></p>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onClose} className="w-full h-14 rounded-2xl bg-[#fff] text-black font-semibold" data-testid="walkin-done">Done</button>
    </div>
  );
}

function LensButton({ children, onClick, disabled, testId, className }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; testId?: string; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testId}
      className={cn("inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] px-4 h-11 text-sm font-semibold disabled:opacity-50 shrink-0", className)}>
      {children}
    </button>
  );
}

function PanelHead({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {children}
      <div className="min-w-0 flex-1">
        <h2 className="text-xl font-semibold leading-tight truncate">{title}</h2>
        {sub && <p className="text-sm text-white/50 truncate">{sub}</p>}
      </div>
      <button type="button" onClick={onClose} className="h-11 w-11 grid place-items-center rounded-full bg-white/[0.06] hover:bg-white/[0.12]" aria-label="Close"><X size={20} /></button>
    </div>
  );
}

function BigAvatar({ name, src, size = 72 }: { name: string; src: string | null; size?: number }) {
  const ini = name.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img src={src} alt="" className="relative rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span className="relative grid place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.36, background: "linear-gradient(140deg, var(--brand), color-mix(in oklab, var(--brand) 35%, #111))" }}>
      {ini}
    </span>
  );
}

function Ring({ value, here, total }: { value: number; here: number; total: number }) {
  const r = 44, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0 h-[108px] w-[108px] sm:h-[124px] sm:w-[124px]" data-testid="kiosk-counts">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="url(#kiosk-ring)" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} className="transition-[stroke-dashoffset] duration-700 ease-out" />
        <defs><linearGradient id="kiosk-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#6ee7b7" /><stop offset="100%" stopColor="#10b981" /></linearGradient></defs>
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-3xl sm:text-4xl font-bold tabular-nums leading-none"><span data-count="here">{here}</span><span className="text-white/35 text-lg sm:text-xl font-semibold">/<span data-count="booked">{total}</span></span></p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-white/50">Here</p>
        </div>
      </div>
    </div>
  );
}

/* ---------- Score pad: big number pad, no phone keyboard ---------- */

function initialEntry(type: ScoreType, ex: KioskScore | null) {
  const out = { a: "", b: "", capped: false };
  if (!ex) return out;
  const cap = cappedParts(ex.display);
  if (cap) return { a: cap.rounds, b: cap.reps, capped: true };
  if (type === "time") out.a = ex.display.replace(/\D/g, "");
  else if (type === "rounds_reps") { const m = ex.display.match(/^(\d+)(?: \+ (\d+)| rounds)$/); if (m) { out.a = m[1]; out.b = m[2] ?? ""; } }
  else out.a = ex.display.replace(/ lb$| reps$/, "");
  return out;
}
/** Stopwatch-style time entry: digits fill from the right (742 -> 7:42, 1205 -> 12:05). */
function timeOf(d: string) {
  const v = d.replace(/^0+/, "");
  if (!v) return "0:00";
  if (v.length <= 2) return `0:${v.padStart(2, "0")}`;
  if (v.length <= 4) return `${v.slice(0, -2)}:${v.slice(-2)}`;
  return `${v.slice(0, -4)}:${v.slice(-4, -2)}:${v.slice(-2)}`;
}

function ScorePad({ person, section, sectionIdx, workoutId, existing, names, next, onClose, onSaved }: {
  person: RosterRow; section: Section; sectionIdx: number; workoutId: string; existing: KioskScore | null; names: LevelNames; next: RosterRow | null;
  onClose: () => void; onSaved: (r: { pr: boolean; display: string }, next: boolean) => void;
}) {
  const type = section.score;
  const [init] = useState(() => initialEntry(type, existing));
  const [a, setA] = useState(init.a);
  const [b, setB] = useState(init.b);
  const [capped, setCapped] = useState(init.capped);
  const [cell, setCell] = useState<"a" | "b">("a");
  const [division, setDivision] = useState(existing?.division ?? "rx");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const two = type === "rounds_reps" || (type === "time" && capped);
  const levels = type !== "load";
  const raw = type === "time" ? (capped ? `cap${a || 0}+${b || 0}` : timeOf(a)) : type === "rounds_reps" ? `${a || 0}+${b || 0}` : a;
  const ready = two ? !!(a || b) : !!a && a !== ".";

  const press = useCallback((k: string) => {
    setErr(null);
    const set = cell === "b" && two ? setB : setA;
    if (k === "back") { set((v) => v.slice(0, -1)); return; }
    if (k === "+") { if (two) setCell((c) => (c === "a" ? "b" : "a")); return; }
    if (k === ".") { if (type === "load") setA((v) => (v.includes(".") ? v : `${v || "0"}.`)); return; }
    set((v) => {
      const max = type === "time" && !capped ? 6 : type === "load" ? 7 : 4;
      return (v + k).replace(/^0+(?=\d)/, "").slice(0, max);
    });
  }, [cell, two, type, capped]);

  const save = (goNext: boolean) => {
    if (!ready || pending) return;
    start(async () => {
      const r = await logScore(workoutId, sectionIdx, person.person_id, type, raw, levels ? division : "rx");
      if (r.error) { setErr(r.error); return; }
      if (r.pr) buzz();
      onSaved({ pr: !!r.pr, display: r.display ?? raw }, goNext);
    });
  };
  const remove = () => existing && start(async () => { const r = await deleteScore(existing.id); if (r.error) setErr(r.error); else onClose(); });

  // a keyboard works too: digits, Backspace, + / Tab to switch boxes, Enter = save & next, Esc = close
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
      else if (e.key === "+" || e.key === "Tab") { e.preventDefault(); press("+"); }
      else if (e.key === ".") press(".");
      else if (e.key === "Enter") { e.preventDefault(); saveRef.current(true); }
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [press, onClose]);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", two ? "+" : type === "load" ? "." : "", "0", "back"];
  const cellBox = (id: "a" | "b", label: string, value: string) => (
    <button type="button" onClick={() => setCell(id)} data-cell={id} aria-pressed={cell === id}
      className={cn("flex-1 rounded-2xl border px-3 py-3 text-center transition", cell === id ? "border-brand bg-brand/10" : "border-white/10 bg-white/[0.03]")}>
      <span className="block text-[11px] uppercase tracking-[0.18em] text-white/50">{label}</span>
      <span className={cn("block text-5xl font-bold tabular-nums tracking-tight", !value && "text-white/20")}>{value || "0"}{cell === id && <span className="kiosk-caret" />}</span>
    </button>
  );

  return (
    <div className="p-5 space-y-4" data-testid="kiosk-score-panel">
      <PanelHead title={person.name} sub={`${sectionLabel(section)}${formatLine(section) ? ` · ${formatLine(section)}` : ""}`} onClose={onClose}>
        <BigAvatar name={person.name} src={person.photo} size={48} />
      </PanelHead>

      {type === "time" && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white/[0.05] p-1">
          {([[false, "Finished"], [true, "Hit the cap"]] as const).map(([v, l]) => (
            <button key={l} type="button" onClick={() => { setCapped(v); setA(""); setB(""); setCell("a"); }} data-capped={v ? "1" : "0"} aria-pressed={capped === v}
              className={cn("h-11 rounded-xl text-sm font-semibold transition", capped === v ? "bg-[#fff] text-black" : "text-white/60")}>{l}</button>
          ))}
        </div>
      )}

      {two ? (
        <div className="flex gap-2">{cellBox("a", capped ? "Rounds done" : "Rounds", a)}{cellBox("b", "+ Reps", b)}</div>
      ) : (
        <div className="rounded-2xl border border-brand/50 bg-brand/[0.07] px-4 py-4 text-center" data-testid="pad-display">
          <span className="block text-[11px] uppercase tracking-[0.18em] text-white/50">{type === "time" ? "Time" : type === "load" ? "Weight (lb)" : "Reps"}</span>
          <span className={cn("block text-6xl font-bold tabular-nums tracking-tight", !a && "text-white/20")}>{type === "time" ? timeOf(a) : a || "0"}<span className="kiosk-caret" /></span>
        </div>
      )}

      {levels && (
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white/[0.05] p-1" role="radiogroup" aria-label="Level">
          {levelOptions(names).map((d) => (
            <button key={d.key} type="button" role="radio" aria-checked={division === d.key} onClick={() => setDivision(d.key)} data-division={d.key}
              className={cn("h-11 rounded-xl text-sm font-semibold truncate px-1 transition", division === d.key ? "bg-[#fff] text-black" : "text-white/60")}>{d.label}</button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2" data-testid="score-pad">
        {keys.map((k, i) => k ? (
          <button key={i} type="button" onClick={() => press(k)} data-key={k}
            className="kiosk-key h-16 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] active:bg-white/[0.18] text-2xl font-semibold tabular-nums grid place-items-center select-none">
            {k === "back" ? <Delete size={24} aria-label="Delete" /> : k === "+" ? <span className="text-base">{cell === "a" ? "Reps →" : "← Rounds"}</span> : k}
          </button>
        ) : <span key={i} />)}
      </div>

      {err && <p className="rounded-xl bg-red-500/10 border border-red-400/30 px-3 py-2 text-sm text-[#fee2e2]" role="alert">{err}</p>}
      {existing && <p className="text-sm text-white/50">Now: <b className="text-white">{existing.display}</b>{existing.is_pr ? " · PR" : ""} <button type="button" onClick={remove} className="ml-2 underline text-white/60">Remove</button></p>}

      <div className="grid grid-cols-[1fr_1.7fr] gap-2 pt-1">
        <button type="button" onClick={() => save(false)} disabled={!ready || pending} data-testid="kiosk-save" className="h-14 rounded-2xl border border-white/15 font-semibold disabled:opacity-40">Save</button>
        <button type="button" onClick={() => save(true)} disabled={!ready || pending} data-testid="kiosk-save-next"
          className="h-14 rounded-2xl bg-brand text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-40 shadow-[0_10px_30px_-10px_var(--brand)] min-w-0 px-2">
          {pending ? <Loader2 size={18} className="animate-spin" /> : <><span className="truncate">{next ? `Save & next: ${next.first_name}` : "Save & finish"}</span><ArrowRight size={18} className="shrink-0" /></>}
        </button>
      </div>
    </div>
  );
}

/* ---------- PR card: one athlete's lifts + percentages ---------- */

function PrCard({ person, known, lift, todayLift, pcts, onPick, onClose }: {
  person: Person | null; known: KioskPr[] | undefined; lift: string | null; todayLift: string | null; pcts: number[];
  onPick: (p: Person) => void; onClose: () => void;
}) {
  const [fetched, setFetched] = useState<KioskPr[] | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Person[]>([]);
  const [pending, start] = useTransition();
  const list = person ? (known ?? fetched) : null;
  const lifts = list ? [...new Set(list.map((p) => p.lift))].sort((x, y) => (x === todayLift ? -1 : y === todayLift ? 1 : 0)) : [];
  const [sel, setSel] = useState<string | null>(null);
  const shown = sel && lifts.includes(sel) ? sel : lift && lifts.includes(lift) ? lift : lifts[0] ?? null;
  const mx = maxOf(list, shown);
  const [custom, setCustom] = useState("");
  const base = Number(custom) > 0 ? Number(custom) : mx?.w ?? 0;

  // someone outside this class: fetch their PRs (people in the class came with the page)
  useEffect(() => {
    if (!person || known) return;
    start(async () => { const r = await kioskPrs(person.person_id); setFetched("error" in r ? [] : r.best); });
  }, [person, known]);
  useEffect(() => {
    const h = setTimeout(async () => {
      if (q.trim().length < 2) { setHits([]); return; }
      const r = await searchPeople(q);
      setHits(r.map((x) => ({ person_id: x.id, name: `${x.first_name} ${x.last_name}`.trim(), first_name: x.first_name, photo: x.photo_url })));
    }, 200);
    return () => clearTimeout(h);
  }, [q]);

  return (
    <div className="p-5 space-y-4" data-testid="kiosk-pr-panel">
      <PanelHead title={person ? person.name : "Find anyone"} sub={person ? "PRs & percentages" : "Search the whole gym"} onClose={onClose}>
        {person && <BigAvatar name={person.name} src={person.photo} size={48} />}
      </PanelHead>
      <div className="relative">
        <Search size={17} className="absolute left-3.5 top-3.5 text-white/40" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={person ? "Someone else?" : "Type a name"} aria-label="Search members" autoFocus={!person}
          className="h-12 w-full rounded-2xl border border-white/10 bg-white/[0.04] pl-10 pr-3 text-base outline-none focus:border-brand" data-testid="pr-search" />
        {hits.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full rounded-2xl border border-white/10 bg-[#1a1a1e] shadow-2xl overflow-hidden divide-y divide-white/[0.06]">
            {hits.slice(0, 6).map((h) => (
              <li key={h.person_id}><button type="button" onClick={() => onPick(h)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.05]"><BigAvatar name={h.name} src={h.photo} size={32} /><span className="font-medium">{h.name}</span></button></li>
            ))}
          </ul>
        )}
      </div>

      {person && !list && pending && <p className="flex items-center gap-2 text-white/50"><Loader2 size={16} className="animate-spin" />Loading PRs…</p>}
      {person && list && (lifts.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/15 p-5 text-center text-white/55">No lifts logged yet. Type a max below to get percentages.</p>
      ) : (
        <ul className="space-y-2" data-testid="pr-list">
          {lifts.map((k) => {
            const rows = list.filter((p) => p.lift === k).sort((x, y) => x.reps - y.reps);
            const m = maxOf(list, k);
            return (
              <li key={k}>
                <button type="button" onClick={() => { setSel(k); setCustom(""); }} data-pr-lift={k} aria-pressed={shown === k}
                  className={cn("w-full rounded-2xl border px-4 py-3 text-left transition", shown === k ? "border-brand bg-brand/10" : "border-white/[0.08] bg-white/[0.03]")}>
                  <span className="flex items-baseline gap-2">
                    <span className="font-semibold flex-1 truncate">{liftLabel(k)}{k === todayLift && <span className="ml-1.5 text-[10px] uppercase tracking-wider text-brand-strong">Today</span>}</span>
                    {m && <span className="text-2xl font-bold tabular-nums" data-pr-max>{m.est ? "≈" : ""}{+m.w.toFixed(1)} lb</span>}
                  </span>
                  <span className="block text-xs text-white/45 truncate">{rows.map((r) => `${r.reps === 1 ? "1RM" : `${r.reps}RM`} ${+r.weight.toFixed(1)}`).join(" · ")}{m?.est ? " · ≈ estimated max" : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ))}

      {person && list && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-brand-strong" />
            <h3 className="font-semibold flex-1">{shown ? liftLabel(shown) : "Percentages"}</h3>
            <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={mx ? String(+mx.w.toFixed(1)) : "Max (lb)"} aria-label="One rep max"
              className="h-10 w-28 rounded-xl border border-white/10 bg-black/30 px-3 text-right tabular-nums outline-none focus:border-brand" />
          </div>
          {base > 0 ? (
            <div className="grid grid-cols-4 gap-1.5" data-testid="pct-table">
              {PCT_STEPS.map((p) => (
                <div key={p} className={cn("rounded-xl py-2 text-center", pcts.includes(p) ? "bg-brand text-white" : "bg-white/[0.05]")}>
                  <div className={cn("text-[11px]", pcts.includes(p) ? "text-white/80" : "text-white/45")}>{p}%</div>
                  <div className="text-lg font-bold tabular-nums">{round5((base * p) / 100)}</div>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-white/50">Type a max to see the percentages.</p>}
          <p className="text-xs text-white/40">{pcts.length ? "Highlighted: the percentages in today's workout. " : ""}Rounded to the nearest 5 lb.</p>
        </div>
      )}
    </div>
  );
}

const KIOSK_CSS = `
.kiosk .kiosk-live { animation: kiosk-live 1.4s ease-in-out infinite; }
@keyframes kiosk-live { 0%,100% { opacity: 1; box-shadow: 0 0 0 0 rgb(239 68 68 / .7); } 50% { opacity: .6; box-shadow: 0 0 0 6px rgb(239 68 68 / 0); } }
.kiosk .kiosk-pop { animation: kiosk-pop .45s cubic-bezier(.2,1.6,.4,1) both; }
@keyframes kiosk-pop { from { transform: scale(0) rotate(-30deg); } to { transform: scale(1) rotate(0); } }
.kiosk .kiosk-in { animation: kiosk-flash .6s ease-out; }
@keyframes kiosk-flash { 0% { box-shadow: 0 0 0 0 rgb(16 185 129 / .55); } 100% { box-shadow: 0 0 0 18px rgb(16 185 129 / 0); } }
.kiosk .kiosk-panel { animation: kiosk-up .32s cubic-bezier(.2,.8,.2,1); }
@media (min-width: 768px) { .kiosk .kiosk-panel { animation-name: kiosk-left; } }
@keyframes kiosk-up { from { transform: translateY(40px); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes kiosk-left { from { transform: translateX(60px); opacity: 0; } to { transform: none; opacity: 1; } }
.kiosk .kiosk-fade { animation: kiosk-fade .25s ease-out; }
@keyframes kiosk-fade { from { opacity: 0; } }
.kiosk .kiosk-toast { animation: kiosk-toast .35s cubic-bezier(.2,1.4,.4,1); }
@keyframes kiosk-toast { from { transform: translate(-50%, -24px); opacity: 0; } }
.kiosk .kiosk-caret { display: inline-block; width: 3px; height: .8em; margin-left: 4px; vertical-align: -.05em; border-radius: 2px; background: var(--brand); animation: kiosk-caret 1s steps(1) infinite; }
@keyframes kiosk-caret { 50% { opacity: 0; } }
.kiosk .kiosk-key { transition: transform .08s, background-color .15s; }
.kiosk .kiosk-key:active { transform: scale(.94); }
@media (prefers-reduced-motion: reduce) { .kiosk * { animation: none !important; transition: none !important; } }
`;
