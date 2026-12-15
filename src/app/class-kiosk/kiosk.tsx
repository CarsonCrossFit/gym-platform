"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/theme";
import { useAppTheme } from "@/components/mobile-shell";
import type { ThemePref } from "@/lib/app-tabs";
import { buzz } from "@/components/phone-helpers";
import { WaiverFix, useResumeAfterWaiver } from "@/components/roster";
import { checkIn, undoCheckIn, searchPeople, bookClass, type BookResult } from "@/lib/booking-actions";
import { kioskPrs, kioskScore, kioskSkip, kioskClear, type KioskPr, type SkipReason } from "./actions";
import { sectionLabel, formatLine, levelOptions, levelName, cappedParts, liftLabel, parseScore, LIFTS, type Level, type Section, type ScoreType } from "@/lib/workouts";
import { fmtYmd, addDays } from "@/lib/time";
import { useLiveScores, LiveDot } from "@/components/workouts/live-scores";
import { cn } from "@/lib/utils";
import type { RosterRow } from "@/lib/roster";
import { Check, ChevronLeft, ChevronRight, LogOut, RefreshCw, Trophy, UserPlus, UserCheck, Gauge, Loader2, CheckCheck, Search, X, Delete, Sparkles, ArrowRight, ListOrdered, Eye, EyeOff, Maximize2, CalendarDays } from "lucide-react";

export type KioskClass = {
  id: string; name: string; starts_at: string; ends_at: string; program: string; programName: string;
  booked: number; here: number; capacity: number; coach: string; mine: boolean;
};
export type KioskScore = { id: string; person_id: string; section: number; value: number; display: string; division: string; note: string | null; is_pr: boolean; prev_display: string | null };
export type KioskSkip = { person_id: string; section: number; reason: SkipReason };
/** A score from someone in another class of the same program that day (All day leaderboard). */
export type KioskDayScore = { person_id: string; section: number; value: number; display: string; division: string; is_pr: boolean; name: string; first_name: string; photo: string | null; at: string | null };
type BoardEntry = { pid: string; name: string; first: string; photo: string | null; value: number; display: string; division: string; is_pr: boolean; at: string | null; inClass: boolean };
/** What the coach just entered, shown at once while it saves (seq tells a late answer from an old save apart). */
type Local = { score: KioskScore | null; skip: SkipReason | null; seq: number; saving?: boolean; seen?: number };
type Saved = { error?: string; ok?: boolean; id?: string; pr?: boolean };
/** Flags anyone in the room may see; the rest (at risk, payment, pain, waiver...) only show with the coach's notes on. */
const PUBLIC_FLAG = /^(First class|New member|Birthday)/;
const NOTES_COOKIE = "kiosk_notes";

const SKIP_LABEL: Record<SkipReason, string> = { no_score: "No score", left_early: "Left early" };
export type KioskMode = "in" | "score" | "pr";
type Msg = BookResult & { pid?: string; act?: "book" | "checkin" | "walkin" };
type Person = { person_id: string; name: string; first_name: string; photo: string | null };
type Panel = { kind: "score"; pid: string } | { kind: "pr"; person: Person | null } | { kind: "add" } | { kind: "board" } | null;

const FLAG: Record<string, string> = {
  red: "bg-red-50 text-red-700", yellow: "bg-amber-50 text-amber-800", green: "bg-emerald-50 text-emerald-800",
  blue: "bg-sky-50 text-sky-800", violet: "bg-violet-50 text-violet-800", gray: "bg-subtle text-muted",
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
export function CoachKiosk({ theme = "light", gymName, logo, tz, day, today, classes, selected, rows, workout, scores, skips, dayScores = [], showNotes = false, minDay, readAt, prs, todayLift, pcts, initialMode, names, exitHref }: {
  theme?: ThemePref; gymName: string; logo: string | null; tz: string; day: string; today: string;
  classes: KioskClass[]; selected: string | null; rows: RosterRow[];
  workout: { id: string; title: string | null; sections: Section[] } | null;
  scores: KioskScore[]; skips: KioskSkip[]; dayScores?: KioskDayScore[]; showNotes?: boolean; minDay: string; readAt?: string; prs: Record<string, KioskPr[]>; todayLift: string | null; pcts: number[]; initialMode: KioskMode;
  names: Level[]; canWaive: boolean; exitHref: string;
}) {
  const router = useRouter();
  useAppTheme(theme);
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
  const [scope, setScope] = useState<"class" | "day">("class");
  // private member notes (at risk, payment, pain...) are hidden unless the coach turns them on; this tablet remembers
  const [notes, setNotes] = useState(showNotes);
  const toggleNotes = () => {
    const on = !notes;
    setNotes(on);
    document.cookie = `${NOTES_COOKIE}=${on ? "1" : "0"}; path=/class-kiosk; max-age=31536000; samesite=lax`;
  };
  const [, start] = useTransition();
  // moving to another day or class: show where we're going at once, dim the old one until it arrives
  const [moving, startMove] = useTransition();
  const [goingTo, setGoingTo] = useState<{ d?: string; s?: string } | null>(null);
  const panelOpen = useRef(false);
  // the full-screen leaderboard keeps refreshing (it's up on the screen for the class); side panels don't
  useEffect(() => { panelOpen.current = !!panel && panel.kind !== "board"; }, [panel]);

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
      if (e.key === "Escape") setPanel((p) => (p?.kind === "board" ? null : p));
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
  // scores: what the server sent, with anything the coach just entered on top (shown at once, saved in the background)
  const [local, setLocal] = useState<Record<string, Local>>({});
  const seq = useRef(0);
  const keyOf = (pid: string, section: number) => `${pid}:${section}`;
  const scoreOf = (pid: string, section: number): KioskScore | null => {
    const l = local[keyOf(pid, section)];
    return l ? l.score : scores.find((s) => s.person_id === pid && s.section === section) ?? null;
  };
  const skipOf = (pid: string, section: number): SkipReason | null => {
    const l = local[keyOf(pid, section)];
    return l ? l.skip : skips.find((s) => s.person_id === pid && s.section === section)?.reason ?? null;
  };
  // fresh scores from the server (live updates): drop what this tablet entered once the server agrees, or after it has
  // had a second look (so a member fixing their own score on their phone shows here too); saves still in flight stay
  const [seenData, setSeenData] = useState({ scores, skips });
  if (seenData.scores !== scores || seenData.skips !== skips) {
    setSeenData({ scores, skips });
    setLocal((m) => {
      let changed = false;
      const n: Record<string, Local> = {};
      for (const [k, l] of Object.entries(m)) {
        if (l.saving) { n[k] = l; continue; }
        const [pid, sec] = [k.slice(0, k.lastIndexOf(":")), Number(k.slice(k.lastIndexOf(":") + 1))];
        const srv = scores.find((x) => x.person_id === pid && x.section === sec) ?? null;
        const srvSkip = skips.find((x) => x.person_id === pid && x.section === sec)?.reason ?? null;
        const agrees = (l.score ? srv?.display === l.score.display && srv?.division === l.score.division : !srv) && (l.skip ?? null) === (srv ? null : srvSkip);
        changed = true;
        if (agrees || (l.seen ?? 0) >= 1) continue;
        n[k] = { ...l, seen: (l.seen ?? 0) + 1 };
      }
      return changed ? n : m;
    });
  }
  // live leaderboard: a score saved anywhere (members' phones, another coach) shows here within a few seconds.
  // Not under the walk-in or PR panels, and not while this tablet is still saving one.
  const savingNow = useRef(false);
  useEffect(() => { savingNow.current = Object.values(local).some((l) => l.saving); }, [local]);
  const panelKind = useRef<string | null>(null);
  useEffect(() => { panelKind.current = panel?.kind ?? null; }, [panel]);
  useLiveScores(workout ? [workout.id] : [], 3000, () => {
    if (savingNow.current || panelKind.current === "add" || panelKind.current === "pr") return false;
    router.refresh();
  }, { since: readAt });
  const doneFor = (pid: string) => partIdx != null && (!!scoreOf(pid, partIdx) || !!skipOf(pid, partIdx));
  // scoring walks people who are here first, then anyone else booked
  const order = [...here, ...notYet];
  const doneCount = order.filter((r) => doneFor(r.person_id)).length;
  const nextAfter = (pid: string) => {
    if (partIdx == null) return null;
    const i = order.findIndex((r) => r.person_id === pid);
    const rest = [...order.slice(i + 1), ...order.slice(0, Math.max(i, 0))];
    return rest.find((r) => !doneFor(r.person_id)) ?? null;
  };

  const started = !!current && nowMs > 0 && new Date(current.starts_at).getTime() - 15 * 60000 < nowMs;
  useResumeAfterWaiver(selected, started, (m) => { setMsg(m); router.refresh(); });
  const go = (q: { d?: string; s?: string }) => {
    setGoingTo(q);
    startMove(() => router.push(`/class-kiosk?${new URLSearchParams({ d: day, ...q })}`));
  };
  const shownDay = moving && goingTo?.d ? goingTo.d : day;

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
  /** Shows a score change at once and saves it in the background; if the save fails it's put back and the coach is told. */
  const commit = (who: RosterRow, sec: number, now: { score: KioskScore | null; skip: SkipReason | null }, run: () => Promise<Saved>, what: string) => {
    const k = keyOf(who.person_id, sec);
    const mine = ++seq.current;
    const before = local[k];
    setLocal((m) => ({ ...m, [k]: { ...now, seq: mine, saving: true } }));
    run().catch((): Saved => ({ error: "The connection dropped." })).then((r) => {
      if (r.error) {
        setLocal((m) => { if (m[k]?.seq !== mine) return m; const n = { ...m }; if (before) n[k] = before; else delete n[k]; return n; });
        setMsg({ ok: false, message: `${what} for ${who.first_name} didn't save: ${r.error} Tap ${who.first_name} to try again.` });
        return;
      }
      setLocal((m) => (m[k]?.seq !== mine ? m : { ...m, [k]: { ...m[k], saving: false, score: m[k].score && { ...m[k].score, id: r.id || m[k].score.id, is_pr: !!r.pr } } }));
      if (r.pr) { buzz(); setToast({ text: `New PR for ${who.first_name}! ${now.score?.display ?? ""}`, pr: true }); }
    });
  };
  const saveScore = (who: RosterRow, sec: number, raw: string, division: string) => {
    const type = workout?.sections[sec]?.score;
    if (!workout || !type || type === "none") return null;
    const p = parseScore(type, raw);
    if ("error" in p) return null;
    const prev = scoreOf(who.person_id, sec);
    commit(who, sec, { score: { id: prev?.id ?? "", person_id: who.person_id, section: sec, value: p.value, display: p.display, division, note: prev?.note ?? null, is_pr: false, prev_display: null }, skip: null },
      () => kioskScore(workout.id, sec, who.person_id, type, raw, division), "The score");
    return p.display;
  };
  const skipScore = (who: RosterRow, sec: number, reason: SkipReason) =>
    workout && commit(who, sec, { score: null, skip: reason }, () => kioskSkip(workout.id, sec, who.person_id, reason), "Do not score");
  const clearScore = (who: RosterRow, sec: number) =>
    workout && commit(who, sec, { score: null, skip: null }, () => kioskClear(workout.id, sec, who.person_id), "Clearing the score");
  /** After a save: on to the next athlete without a score, or close when everyone's done. */
  const advance = (who: RosterRow, goNext: boolean, text: string) => {
    setToast({ text });
    if (!goNext) { setPanel(null); return; }
    const n = nextAfter(who.person_id);
    if (n) setPanel({ kind: "score", pid: n.person_id });
    else { setPanel(null); setToast({ text: "Everyone's scored. Nice work!" }); }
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
  // the side leaderboard for the part being scored: level first, then best score
  const showBoard = mode === "score" && !!workout && partIdx != null && active.length > 0;
  const mineOnBoard: BoardEntry[] = partIdx == null ? [] : order.flatMap((r) => {
    const sc = scoreOf(r.person_id, partIdx);
    return sc ? [{ pid: r.person_id, name: r.name, first: r.first_name, photo: r.photo, value: sc.value, display: sc.display, division: sc.division, is_pr: sc.is_pr, at: null, inClass: true }] : [];
  });
  const othersOnBoard: BoardEntry[] = scope === "day" && partIdx != null ? dayScores.filter((d) => d.section === partIdx)
    .map((d) => ({ pid: d.person_id, name: d.name, first: d.first_name, photo: d.photo, value: d.value, display: d.display, division: d.division, is_pr: d.is_pr, at: d.at ? fmt(d.at) : null, inClass: false })) : [];
  const divRank = (d: string) => { const i = names.findIndex((l) => l.key === d); return i < 0 ? names.length : i; };
  const board = [...mineOnBoard, ...othersOnBoard]
    .sort((x, y) => divRank(x.division) - divRank(y.division) || (scoringPart?.score === "time" ? x.value - y.value : y.value - x.value));
  const boardSkipped = partIdx == null ? [] : order.flatMap((r) => { const sk = skipOf(r.person_id, partIdx); return sk ? [{ r, sk }] : []; });
  const boardEl = (wide: boolean) => scoringPart && (
    <Board part={scoringPart} entries={board} skipped={boardSkipped} names={names} wide={wide} current={scorePerson?.person_id ?? null}
      scope={scope} onScope={setScope} classLabel={current ? fmt(current.starts_at) : ""}
      onPick={(pid) => setPanel({ kind: "score", pid })} onExpand={() => setPanel({ kind: "board" })} />
  );

  return (
    <div className={cn("kiosk min-h-dvh bg-bg text-ink flex flex-col pb-32", theme === "dark" && "app-dark", theme === "auto" && "app-auto")} data-testid="class-kiosk">
      <style>{KIOSK_CSS}</style>

      {/* top bar */}
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-surface/90 border-b border-line" aria-busy={moving || undefined}>
        <div className="flex items-center gap-3 px-4 sm:px-6 h-16">
          <Logo name={gymName} logo={logo} size={34} />
          <div className="min-w-0 hidden sm:block">
            <p className="truncate font-semibold leading-tight">{gymName}</p>
            <p className="text-xs uppercase tracking-[0.18em] text-muted leading-tight">Coach kiosk</p>
          </div>
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <button type="button" onClick={() => go({ d: addDays(shownDay, -1) })} disabled={shownDay <= minDay} className="h-11 w-11 grid place-items-center rounded-full hover:bg-subtle active:bg-line disabled:opacity-30" aria-label="Day before" data-testid="kiosk-day-back"><ChevronLeft size={20} /></button>
            {/* tap the date for a calendar */}
            <label className="relative h-11 inline-flex items-center gap-1.5 rounded-full px-3 hover:bg-subtle active:bg-line cursor-pointer" title="Pick a date">
              {moving ? <Loader2 size={16} className="animate-spin text-brand" aria-label="Loading" /> : <CalendarDays size={16} className="text-muted" aria-hidden />}
              <span className="text-sm font-medium whitespace-nowrap min-w-12 text-center" data-testid="kiosk-day">{shownDay === today ? "Today" : fmtYmd(shownDay)}</span>
              <input type="date" value={shownDay} min={minDay} max={today} aria-label="Pick a date" data-testid="kiosk-date"
                onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v !== day) go({ d: v }); }}
                onClick={(e) => openPicker(e.currentTarget)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPicker(e.currentTarget); } }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer" />
            </label>
            <button type="button" onClick={() => go({ d: addDays(shownDay, 1) })} disabled={shownDay >= today} className="h-11 w-11 grid place-items-center rounded-full hover:bg-subtle active:bg-line disabled:opacity-30" aria-label="Next day" data-testid="kiosk-day-next"><ChevronRight size={20} /></button>
            <span className="ml-3 hidden md:inline text-3xl font-semibold tabular-nums tracking-tight">{clock}</span>
            <button type="button" onClick={toggleNotes} aria-pressed={notes} data-testid="kiosk-notes" title={notes ? "Hide private notes (at risk, payment, pain)" : "Show private notes (at risk, payment, pain)"}
              className={cn("ml-2 h-11 rounded-full px-3 inline-flex items-center gap-1.5 text-sm font-medium transition", notes ? "bg-brand-soft text-brand-strong" : "text-muted hover:bg-subtle")}>
              {notes ? <Eye size={18} /> : <EyeOff size={18} />}<span className="hidden sm:inline">{notes ? "Notes on" : "Notes off"}</span>
            </button>
            <button type="button" onClick={() => router.refresh()} className="h-11 w-11 grid place-items-center rounded-full text-muted hover:bg-subtle" aria-label="Refresh" title="Refresh"><RefreshCw size={18} /></button>
            <Link href={exitHref} className="h-11 w-11 grid place-items-center rounded-full text-muted hover:bg-subtle" aria-label="Exit kiosk" title="Exit kiosk"><LogOut size={18} /></Link>
          </div>
        </div>
        {moving && <span className="kiosk-progress absolute left-0 bottom-0 h-0.5 bg-brand" aria-hidden />}
        {/* the day's classes */}
        <nav className="flex gap-2 overflow-x-auto px-4 sm:px-6 pb-3 [scrollbar-width:none]" data-testid="kiosk-classes" aria-label="Classes">
          {classes.length === 0 && <p className="text-sm text-muted py-2">No classes on this day.</p>}
          {classes.map((c) => {
            const on = moving && goingTo ? goingTo.s === c.id : c.id === selected;
            const st = new Date(c.starts_at).getTime(), en = new Date(c.ends_at).getTime();
            const past = nowMs > 0 && en < nowMs;
            const live = nowMs > 0 && st <= nowMs && nowMs <= en;
            return (
              <button key={c.id} type="button" onClick={() => go({ s: c.id })} data-kiosk-class={c.id} aria-current={on ? "true" : undefined}
                className={cn("relative shrink-0 rounded-2xl px-3.5 py-1.5 text-left min-w-[116px] border transition",
                  on ? "border-transparent bg-brand text-brand-fg" : "border-line bg-surface hover:bg-subtle", !on && past && "opacity-50")}>
                <span className="flex items-center gap-1.5 text-base font-semibold leading-tight">
                  {live && <span className={cn("kiosk-live h-2 w-2 rounded-full", on ? "bg-brand-fg" : "bg-brand")} aria-label="Live" />}{fmt(c.starts_at)}
                </span>
                <span className={cn("block text-xs leading-tight truncate max-w-[150px]", on ? "opacity-80" : "text-muted")}>{c.name}{c.mine ? " · You" : ""}</span>
                <span className="mt-1.5 block h-1 rounded-full bg-black/10 overflow-hidden"><span className={cn("block h-full rounded-full", on ? "bg-brand-fg" : "bg-brand")} style={{ width: `${c.booked ? Math.min(100, (c.here / c.booked) * 100) : 0}%` }} /></span>
              </button>
            );
          })}
        </nav>
      </header>

      {current ? (
        <main className={cn("flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 space-y-3.5 transition-opacity", moving && "opacity-50 pointer-events-none")}>
          {/* hero: class, time state, here ring */}
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-tight truncate">{current.name} <span className="text-muted">{fmt(current.starts_at)}</span></h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                {timeState && (
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider", timeState.live ? "bg-brand-soft text-brand-strong" : "bg-subtle text-muted")} data-testid="kiosk-time">
                    {timeState.live && <span className="kiosk-live h-1.5 w-1.5 rounded-full bg-brand" />}{timeState.label}
                  </span>
                )}
                <span>{current.coach ? `Coach ${current.coach}` : "No coach"}{waiting.length ? ` · ${waiting.length} on the waitlist` : ""}</span>
              </p>
            </div>
            <Ring value={ring} here={here.length} total={active.length} />
          </div>

          {msg && !msg.ok && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-red-900 flex items-start gap-3" role="alert" data-testid="kiosk-msg">
              <span className="flex-1">{msg.message}<WaiverFix res={msg} personId={msg.pid ?? null} act={msg.act ?? "checkin"} extra={selected ? { s: selected, d: day } : {}} /></span>
              <button type="button" onClick={() => setMsg(null)} aria-label="Dismiss" className="text-red-700"><X size={18} /></button>
            </div>
          )}

          {/* lens bar: changes with the dock */}
          <div className="min-h-12 flex flex-wrap items-center gap-2" data-testid="kiosk-lens">
            {mode === "in" && <>
              <LensButton onClick={() => setPanel({ kind: "add" })} testId="kiosk-add"><UserPlus size={18} />Add walk-ins</LensButton>
              {notYet.length > 1 && <LensButton onClick={checkAll} disabled={allBusy} testId="kiosk-check-all">{allBusy ? <Loader2 size={18} className="animate-spin" /> : <CheckCheck size={18} />}Check in all {notYet.length}</LensButton>}
              <p className="text-sm text-muted ml-auto hidden sm:block">Tap someone to check them in. Tap twice to undo.</p>
            </>}
            {mode === "score" && (!workout || !scored.length ? (
              <p className="text-muted">{!workout ? `No workout is set for ${current.programName} on this day.` : "Nothing in today's workout is scored."}</p>
            ) : <>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] -mx-1 px-1 max-w-full">
                {scored.map(({ s, i }) => (
                  <button key={i} type="button" onClick={() => setPart(i)} data-kiosk-part={i} aria-pressed={partIdx === i}
                    className={cn("shrink-0 rounded-full px-4 h-11 text-sm font-semibold border transition", partIdx === i ? "bg-brand text-brand-fg border-transparent" : "border-line bg-surface text-ink hover:bg-subtle")}>
                    {sectionLabel(s)}{formatLine(s) ? <span className={partIdx === i ? "opacity-70" : "text-muted"}> · {formatLine(s)}</span> : ""}
                  </button>
                ))}
              </div>
              <LensButton onClick={() => setPanel({ kind: "board" })} testId="kiosk-board-open"><ListOrdered size={17} />Leaderboard</LensButton>
              <div className="ml-auto flex items-center gap-3 text-sm text-muted" data-testid="kiosk-score-progress">
                <span className="tabular-nums"><b className="text-ink">{doneCount}</b> / {order.length} scored</span>
                <span className="h-1.5 w-28 rounded-full bg-subtle overflow-hidden"><span className="block h-full bg-brand rounded-full transition-[width] duration-500" style={{ width: `${order.length ? (doneCount / order.length) * 100 : 0}%` }} /></span>
              </div>
            </>)}
            {mode === "pr" && <>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] -mx-1 px-1 max-w-full">
                {[...new Set([todayLift, ...liftsWithData, ...LIFTS.map((l) => l.key)].filter(Boolean) as string[])].map((k) => (
                  <button key={k} type="button" onClick={() => setLift(k)} data-lens-lift={k} aria-pressed={lift === k}
                    className={cn("shrink-0 rounded-full px-4 h-11 text-sm font-semibold border transition", lift === k ? "bg-brand text-brand-fg border-transparent" : "border-line bg-surface text-ink hover:bg-subtle", !liftsWithData.includes(k) && k !== todayLift && lift !== k && "opacity-50")}>
                    {liftLabel(k)}{k === todayLift && <span className={cn("ml-1.5 text-[10px] uppercase tracking-wider", lift === k ? "opacity-80" : "text-brand-strong")}>Today</span>}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] max-w-full">
                {[...new Set([...pcts, 60, 70, 75, 80, 85, 90, 100])].sort((a, b) => a - b).map((p) => (
                  <button key={p} type="button" onClick={() => setPct(p)} data-lens-pct={p} aria-pressed={pct === p}
                    className={cn("shrink-0 rounded-xl h-10 min-w-12 px-2.5 text-sm font-semibold tabular-nums border transition",
                      pct === p ? "bg-brand text-brand-fg border-transparent" : pcts.includes(p) ? "border-brand/60 text-brand-strong bg-brand-soft" : "border-line text-muted bg-surface")}>
                    {p === 100 ? "Max" : `${p}%`}
                  </button>
                ))}
              </div>
              <LensButton onClick={() => setPanel({ kind: "pr", person: null })} testId="pr-find" className="ml-auto"><Search size={17} />Find anyone</LensButton>
            </>}
          </div>

          {/* the athletes */}
          {active.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line-strong p-10 text-center text-muted">
              <p className="text-lg">Nobody booked yet.</p>
              <button type="button" onClick={() => setPanel({ kind: "add" })} className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand text-brand-fg px-5 h-12 font-semibold"><UserPlus size={18} />Add walk-ins</button>
            </div>
          ) : (
            <div className={cn(showBoard && "lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-5 lg:items-start")}>
            {/* wide, short cards so a whole class fits on one tablet screen */}
            <ul className="grid gap-2.5 grid-cols-[repeat(auto-fill,minmax(160px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]" data-testid="kiosk-roster">
              {active.map((r) => {
                const inn = statusOf(r) === "attended";
                const sc = mode === "score" && partIdx != null ? scoreOf(r.person_id, partIdx) : null;
                const sk = mode === "score" && partIdx != null && !sc ? skipOf(r.person_id, partIdx) : null;
                const saving = mode === "score" && partIdx != null && !!local[keyOf(r.person_id, partIdx)]?.saving;
                const mx = mode === "pr" ? maxOf(prs[r.person_id], lift) : null;
                const dim = mode !== "in" && !inn;
                const flags = notes ? r.flags : r.flags.filter((f) => PUBLIC_FLAG.test(f.label));
                return (
                  <li key={r.booking_id}>
                    <button type="button" onClick={() => tap(r)} disabled={mode === "in" && busy === r.booking_id}
                      data-kiosk-person={r.person_id} data-here={inn ? "1" : "0"} data-arming={arm === r.booking_id ? "1" : undefined}
                      aria-pressed={mode === "in" ? inn : undefined}
                      className={cn("kiosk-tile relative w-full h-full rounded-2xl px-3 pt-2.5 pb-2 flex flex-col text-left border transition-all duration-300 active:scale-[0.98]",
                        mode === "in" && inn ? "kiosk-in border-brand bg-brand-soft" : "border-line bg-surface hover:bg-subtle",
                        arm === r.booking_id && "border-amber-400 bg-amber-50", dim && "opacity-55")}>
                      {saving && <span className="kiosk-live absolute top-2.5 right-2.5 h-2 w-2 rounded-full bg-brand" data-saving aria-label="Saving" />}
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="relative shrink-0">
                          <span className={cn("absolute -inset-0.5 rounded-full transition", mode === "in" && inn ? "ring-2 ring-brand" : "ring-1 ring-line")} />
                          <BigAvatar name={r.name} src={r.photo} size={40} />
                          {mode === "in" && inn && <span className="kiosk-pop absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-brand text-brand-fg grid place-items-center ring-2 ring-surface"><Check size={12} strokeWidth={3.5} /></span>}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold leading-tight truncate text-[15px]" title={r.name}>{r.name}</span>
                          {flags.length > 0 && (
                            <span className="mt-0.5 flex items-center gap-1 min-w-0" data-flags>
                              <span className={cn("rounded-full px-1.5 py-px text-[11px] font-medium leading-4 truncate min-w-0", FLAG[flags[0].tone] ?? FLAG.gray)}>{flags[0].label}</span>
                              {flags.length > 1 && <span className="shrink-0 text-[11px] text-muted" title={flags.slice(1).map((f) => f.label).join(", ")}>+{flags.length - 1}</span>}
                            </span>
                          )}
                        </span>
                      </span>
                      {/* the result line, set off by a rule */}
                      <span className="flex-1 min-h-2" aria-hidden />
                      <span className={cn("pt-1.5 w-full border-t", mode === "in" && inn ? "border-brand/30" : "border-line")} data-tile-foot>
                        <span className="flex items-center gap-2 min-h-7">
                          {mode === "in" && (busy === r.booking_id ? <Loader2 size={18} className="animate-spin text-muted" />
                            : arm === r.booking_id ? <span className="text-xs font-semibold text-amber-800">Tap again to undo</span>
                            : inn ? <span className="text-xs font-semibold uppercase tracking-wider text-brand-strong">Checked in</span>
                            : <span className="text-xs text-muted">Tap to check in</span>)}
                          {mode === "score" && (sc ? (<>
                            <span className="min-w-0 truncate text-lg font-bold tabular-nums tracking-tight" data-score-display>{sc.display}</span>
                            <span className="ml-auto shrink-0 flex items-center gap-1 text-[11px] text-muted">{sc.is_pr && <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold"><Trophy size={11} />PR</span>}{scoringPart?.score !== "load" && levelOptions(names).length > 1 && levelName(names, sc.division)}</span>
                          </>) : sk ? (
                            <span className="flex items-center gap-2" data-skip={sk}>
                              <span className="inline-flex items-center rounded-full bg-subtle text-muted px-2.5 h-7 text-xs font-semibold whitespace-nowrap">{SKIP_LABEL[sk]}</span>
                              <span className="hidden sm:inline text-[11px] text-muted whitespace-nowrap">Do not score</span>
                            </span>
                          ) : <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-line-strong px-3 h-7 text-xs font-semibold text-muted">+ Score</span>)}
                          {mode === "pr" && (mx ? (
                            <span className="flex w-full items-center gap-2" data-pr-tile>
                              <span className="text-lg font-bold tabular-nums tracking-tight">{mx.est ? "≈" : ""}{+mx.w.toFixed(1)}<span className="text-sm font-medium text-muted"> lb</span></span>
                              {pct !== 100 && <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-brand-soft text-brand-strong px-2.5 py-0.5 text-xs font-bold tabular-nums">{pct}% · {round5((mx.w * pct) / 100)}</span>}
                            </span>
                          ) : <span className="text-xs text-muted">No {liftLabel(lift).toLowerCase() || "lift"} yet</span>)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {showBoard && <aside className="hidden lg:block sticky top-36 rounded-3xl border border-line bg-surface p-4 max-h-[calc(100dvh-250px)] overflow-y-auto">{boardEl(false)}</aside>}
            </div>
          )}

          {mode === "in" && waiting.length > 0 && (
            <section>
              <h2 className="text-xs uppercase tracking-[0.18em] text-muted mb-2">Waitlist</h2>
              <ul className="flex flex-wrap gap-2">
                {waiting.map((r) => (
                  <li key={r.booking_id} className="flex items-center gap-2 rounded-full border border-line bg-surface pl-1 pr-1 h-12">
                    <span className="w-6 text-center text-xs font-bold text-amber-700">#{r.position}</span>
                    <BigAvatar name={r.name} src={r.photo} size={32} />
                    <span className="font-medium px-1">{r.name}</span>
                    <button type="button" onClick={() => toggle(r)} disabled={busy === r.booking_id} className="h-10 rounded-full bg-brand text-brand-fg px-4 text-sm font-semibold">Check in</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </main>
      ) : (
        <main className="flex-1 grid place-items-center p-8 text-center text-muted"><p className="text-lg">No classes on this day.</p></main>
      )}

      {/* the dock */}
      {current && (
        <nav className="fixed bottom-0 inset-x-0 z-30 flex justify-center px-3 pb-[max(14px,env(safe-area-inset-bottom))] pointer-events-none" aria-label="What a tap does">
          <div className="pointer-events-auto relative grid grid-cols-3 w-full max-w-[560px] rounded-[28px] border border-line bg-surface/90 backdrop-blur-2xl p-1.5 shadow-[var(--shadow-float)]" role="tablist">
            <span aria-hidden className="absolute top-1.5 bottom-1.5 left-1.5 rounded-[22px] bg-brand transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]"
              style={{ width: "calc((100% - 12px) / 3)", transform: `translateX(${["in", "score", "pr"].indexOf(mode) * 100}%)` }} />
            {([
              ["in", "Check in", UserCheck, `${here.length}/${active.length} here`],
              ["score", "Scores", Trophy, scored.length ? `${doneCount}/${order.length} scored` : "No scores today"],
              ["pr", "PRs", Gauge, lift ? liftLabel(lift) : ""],
            ] as const).map(([k, label, Icon, badge]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)} data-kiosk-mode={k}
                className={cn("relative z-10 h-16 rounded-[22px] flex flex-col items-center justify-center gap-0.5 transition-colors", mode === k ? "text-brand-fg" : "text-muted hover:text-ink")}>
                <span className="flex items-center gap-2 text-base font-semibold"><Icon size={20} aria-hidden />{label}</span>
                <span className={cn("text-[11px] tabular-nums leading-none truncate max-w-full px-1", mode === k ? "opacity-80" : "text-muted")}>{badge}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {toast && (
        <div className={cn("kiosk-toast fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 h-12 flex items-center gap-2 font-semibold shadow-2xl whitespace-nowrap", toast.pr ? "bg-amber-100 text-amber-900 border border-amber-300" : "bg-surface text-ink border border-line")} role="status" data-testid="kiosk-toast">
          {toast.pr ? <Trophy size={18} /> : <Check size={18} />}{toast.text}
        </div>
      )}

      {/* full-screen leaderboard: Rx / Scaled / Foundations side by side, big enough to show the class */}
      {panel?.kind === "board" && scoringPart && current && (
        <div className="kiosk-fade fixed inset-0 z-40 bg-bg overflow-y-auto" role="dialog" aria-modal="true" aria-label="Leaderboard" data-testid="kiosk-bigboard">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight truncate">{sectionLabel(scoringPart)}{formatLine(scoringPart) ? <span className="text-muted"> · {formatLine(scoringPart)}</span> : null}</h2>
                <p className="text-muted truncate flex items-center gap-2"><span className="truncate">{scope === "day" ? `Everyone in ${current.programName} today` : `${current.name} ${fmt(current.starts_at)}`}</span><LiveDot className="text-sm shrink-0" /></p>
              </div>
              <button type="button" onClick={() => setPanel(null)} className="h-12 w-12 grid place-items-center rounded-full bg-subtle hover:bg-line" aria-label="Close leaderboard" data-testid="bigboard-close"><X size={22} /></button>
            </div>
            <div className="mt-4">{boardEl(true)}</div>
          </div>
        </div>
      )}

      {/* side panel (bottom sheet on phones) */}
      {panel && panel.kind !== "board" && (
        <div className="fixed inset-0 z-40" role="dialog" aria-modal="true">
          <button type="button" className="kiosk-fade absolute inset-0 bg-black/40 backdrop-blur-sm" aria-label="Close" onClick={() => setPanel(null)} />
          {/* while scoring on a tablet, the leaderboard floats beside the number pad and updates as each score goes in */}
          {panel.kind === "score" && showBoard && (
            <aside className="kiosk-fade hidden lg:block absolute top-20 right-[456px] w-[280px] max-h-[calc(100dvh-100px)] overflow-y-auto rounded-3xl border border-line bg-surface p-4 shadow-2xl" data-testid="kiosk-board-float">
              {boardEl(false)}
            </aside>
          )}
          <div className="kiosk-panel absolute inset-x-0 bottom-0 max-h-[92dvh] md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[440px] overflow-y-auto rounded-t-3xl md:rounded-none md:rounded-l-3xl bg-surface border-t md:border-t-0 md:border-l border-line shadow-2xl">
            {panel.kind === "score" && workout && partIdx != null && scorePerson && (
              <ScorePad key={`${scorePerson.person_id}-${partIdx}`} person={scorePerson} section={workout.sections[partIdx]}
                existing={scoreOf(scorePerson.person_id, partIdx)} skip={skipOf(scorePerson.person_id, partIdx)} names={names} next={nextAfter(scorePerson.person_id)} onClose={() => setPanel(null)}
                onSave={(raw, division, goNext) => {
                  const shown = saveScore(scorePerson, partIdx, raw, division);
                  if (shown) advance(scorePerson, goNext, `${scorePerson.first_name}: ${shown}`);
                }}
                onSkip={(reason) => { skipScore(scorePerson, partIdx, reason); advance(scorePerson, true, `${scorePerson.first_name}: ${SKIP_LABEL[reason]}`); }}
                onClear={(close) => { clearScore(scorePerson, partIdx); if (close) setPanel(null); }} />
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
        <Search size={18} className="absolute left-4 top-[18px] text-muted" />
        <input ref={input} value={q} autoFocus onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Type a name, press Enter" aria-label="Walk-in name"
          data-testid="walkin-search" autoComplete="off" enterKeyHint="go"
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); void enter(); }
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((n) => Math.min(n + 1, Math.max(list.length - 1, 0))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((n) => Math.max(n - 1, 0)); }
            else if (e.key === "Escape") onClose();
          }}
          className="h-14 w-full rounded-2xl border border-line bg-surface pl-11 pr-3 text-lg outline-none focus:border-brand" />
      </div>
      {list.length > 0 && (
        <ul className="rounded-2xl border border-line bg-surface overflow-hidden divide-y divide-line" data-testid="walkin-hits">
          {list.slice(0, 6).map((h, i) => {
            const there = inClass.get(h.id);
            return (
              <li key={h.id}>
                <button type="button" onClick={() => void add(h)} onMouseEnter={() => setSel(i)} data-walkin-hit={h.id}
                  className={cn("w-full flex items-center gap-3 px-3 py-2.5 text-left", i === sel ? "bg-brand-soft" : "hover:bg-subtle")}>
                  <BigAvatar name={h.name} src={h.photo} size={36} />
                  <span className="flex-1 min-w-0 font-medium truncate">{h.name}</span>
                  {there === "attended" ? <span className="text-xs text-emerald-700">Already here</span>
                    : there ? <span className="text-xs text-muted">Booked</span>
                    : h.status === "lead" ? <span className="text-xs text-muted">Lead</span> : null}
                  {i === sel && <span className="hidden sm:inline text-[11px] rounded-md border border-line-strong px-1.5 py-0.5 text-muted">Enter</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {q.trim().length >= 2 && hits.q === q.trim() && !list.length && <p className="text-sm text-muted">No one by that name. Add new people from People first.</p>}

      {added.length > 0 && (
        <ul className="space-y-2" data-testid="walkin-added">
          {added.map((a) => (
            <li key={a.id} data-walkin-added={a.id} data-state={a.state}
              className={cn("kiosk-fade rounded-2xl border px-3 py-2.5", a.state === "in" ? "border-brand/50 bg-brand-soft" : a.state === "error" ? "border-red-200 bg-red-50" : "border-line bg-surface")}>
              <span className="flex items-center gap-3">
                <BigAvatar name={a.name} src={a.photo} size={32} />
                <span className="flex-1 min-w-0 font-medium truncate">{a.name}</span>
                {a.state === "busy" && <Loader2 size={18} className="animate-spin text-muted" />}
                {a.state === "in" && <span className="kiosk-pop h-7 w-7 rounded-full bg-brand text-brand-fg grid place-items-center"><Check size={16} strokeWidth={3.5} /></span>}
              </span>
              {a.state === "error" && a.res && <p className="mt-1.5 text-sm text-red-900">{a.res.message}<WaiverFix res={a.res} personId={a.id} act="walkin" extra={extra} /></p>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onClose} className="w-full h-14 rounded-2xl border border-line-strong bg-surface font-semibold" data-testid="walkin-done">Done</button>
    </div>
  );
}

function LensButton({ children, onClick, disabled, testId, className }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; testId?: string; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testId}
      className={cn("inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface hover:bg-subtle px-4 h-11 text-sm font-semibold disabled:opacity-50 shrink-0", className)}>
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
        {sub && <p className="text-sm text-muted truncate">{sub}</p>}
      </div>
      <button type="button" onClick={onClose} className="h-11 w-11 grid place-items-center rounded-full bg-subtle hover:bg-line" aria-label="Close"><X size={20} /></button>
    </div>
  );
}

function BigAvatar({ name, src, size = 72 }: { name: string; src: string | null; size?: number }) {
  const ini = name.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img src={src} alt="" className="relative rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span className="relative grid place-items-center rounded-full font-semibold bg-brand-soft text-brand-strong"
      style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {ini}
    </span>
  );
}

function Ring({ value, here, total }: { value: number; here: number; total: number }) {
  const r = 44, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0 h-[68px] w-[68px] sm:h-[76px] sm:w-[76px]" data-testid="kiosk-counts">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--brand)" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} className="transition-[stroke-dashoffset] duration-700 ease-out" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-xl sm:text-2xl font-bold tabular-nums leading-none"><span data-count="here">{here}</span><span className="text-muted text-lg sm:text-xl font-semibold">/<span data-count="booked">{total}</span></span></p>
          <p className="mt-0.5 text-[9px] uppercase tracking-[0.2em] text-muted">Here</p>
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

function ScorePad({ person, section, existing, skip, names, next, onClose, onSave, onSkip, onClear }: {
  person: RosterRow; section: Section; existing: KioskScore | null; skip: SkipReason | null; names: Level[]; next: RosterRow | null;
  onClose: () => void; onSave: (raw: string, division: string, next: boolean) => void; onSkip: (reason: SkipReason) => void; onClear: (close: boolean) => void;
}) {
  const type = section.score;
  const [init] = useState(() => initialEntry(type, existing));
  const [a, setA] = useState(init.a);
  const [b, setB] = useState(init.b);
  const [capped, setCapped] = useState(init.capped);
  const [cell, setCell] = useState<"a" | "b">("a");
  const opts = levelOptions(names), top = opts[0]?.key ?? "rx";
  const [division, setDivision] = useState(existing?.division ?? top);
  const [err, setErr] = useState<string | null>(null);
  const two = type === "rounds_reps" || (type === "time" && capped);
  const levels = type !== "load" && opts.length > 1;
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

  // checks the entry here, then hands it over: the kiosk shows it and moves on while it saves
  const save = (goNext: boolean) => {
    if (!ready) return;
    const p = parseScore(type, raw);
    if ("error" in p) { setErr(p.error); return; }
    onSave(raw, levels ? division : top, goNext);
  };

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
      className={cn("flex-1 rounded-2xl border px-3 py-3 text-center transition", cell === id ? "border-brand bg-brand-soft" : "border-line bg-surface")}>
      <span className="block text-[11px] uppercase tracking-[0.18em] text-muted">{label}</span>
      <span className={cn("block text-5xl font-bold tabular-nums tracking-tight", !value && "opacity-30")}>{value || "0"}{cell === id && <span className="kiosk-caret" />}</span>
    </button>
  );

  return (
    <div className="p-5 space-y-4" data-testid="kiosk-score-panel">
      <PanelHead title={person.name} sub={`${sectionLabel(section)}${formatLine(section) ? ` · ${formatLine(section)}` : ""}`} onClose={onClose}>
        <BigAvatar name={person.name} src={person.photo} size={48} />
      </PanelHead>

      {type === "time" && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1">
          {([[false, "Finished"], [true, "Hit the cap"]] as const).map(([v, l]) => (
            <button key={l} type="button" onClick={() => { setCapped(v); setA(""); setB(""); setCell("a"); }} data-capped={v ? "1" : "0"} aria-pressed={capped === v}
              className={cn("h-11 rounded-xl text-sm font-semibold transition", capped === v ? "bg-surface text-ink shadow-sm" : "text-muted")}>{l}</button>
          ))}
        </div>
      )}

      {two ? (
        <div className="flex gap-2">{cellBox("a", capped ? "Rounds done" : "Rounds", a)}{cellBox("b", "+ Reps", b)}</div>
      ) : (
        <div className="rounded-2xl border border-brand bg-brand-soft px-4 py-4 text-center" data-testid="pad-display">
          <span className="block text-[11px] uppercase tracking-[0.18em] text-muted">{type === "time" ? "Time" : type === "load" ? "Weight (lb)" : "Reps"}</span>
          <span className={cn("block text-6xl font-bold tabular-nums tracking-tight", !a && "opacity-30")}>{type === "time" ? timeOf(a) : a || "0"}<span className="kiosk-caret" /></span>
        </div>
      )}

      {levels && (
        <div className={cn("grid gap-1 rounded-2xl bg-surface p-1", opts.length === 2 ? "grid-cols-2" : opts.length === 4 ? "grid-cols-4" : "grid-cols-3")} role="radiogroup" aria-label="Level">
          {opts.map((d) => (
            <button key={d.key} type="button" role="radio" aria-checked={division === d.key} onClick={() => setDivision(d.key)} data-division={d.key}
              className={cn("h-11 rounded-xl text-sm font-semibold truncate px-1 transition", division === d.key ? "bg-surface text-ink shadow-sm" : "text-muted")}>{d.label}</button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2" data-testid="score-pad">
        {keys.map((k, i) => k ? (
          <button key={i} type="button" onClick={() => press(k)} data-key={k}
            className="kiosk-key h-16 rounded-2xl bg-subtle hover:bg-line active:bg-line-strong text-2xl font-semibold tabular-nums grid place-items-center select-none">
            {k === "back" ? <Delete size={24} aria-label="Delete" /> : k === "+" ? <span className="text-base">{cell === "a" ? "Reps →" : "← Rounds"}</span> : k}
          </button>
        ) : <span key={i} />)}
      </div>

      {err && <p className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-900" role="alert">{err}</p>}
      {existing && <p className="text-sm text-muted">Now: <b className="text-ink">{existing.display}</b>{existing.is_pr ? " · PR" : ""} <button type="button" onClick={() => onClear(true)} className="ml-2 underline text-muted" data-testid="kiosk-remove">Remove</button></p>}
      {skip && <p className="text-sm text-muted" data-testid="kiosk-skip-note">Marked do not score: <b className="text-ink">{SKIP_LABEL[skip]}</b> <button type="button" onClick={() => onClear(false)} className="ml-2 underline text-muted" data-testid="kiosk-skip-undo">Undo</button></p>}

      <div className="grid grid-cols-[1fr_1.7fr] gap-2 pt-1">
        <button type="button" onClick={() => save(false)} disabled={!ready} data-testid="kiosk-save" className="h-14 rounded-2xl border border-line-strong font-semibold disabled:opacity-40">Save</button>
        <button type="button" onClick={() => save(true)} disabled={!ready} data-testid="kiosk-save-next"
          className="h-14 rounded-2xl bg-brand text-brand-fg font-semibold flex items-center justify-center gap-2 disabled:opacity-40 min-w-0 px-2">
          <span className="truncate">{next ? `Save & next: ${next.first_name}` : "Save & finish"}</span><ArrowRight size={18} className="shrink-0" />
        </button>
      </div>
      {/* no score to give (didn't do it, left early): mark it and move on */}
      <div className="flex items-center gap-2" data-testid="kiosk-dns">
        <span className="text-sm font-medium text-muted shrink-0 pr-1">Do not score</span>
        {(Object.keys(SKIP_LABEL) as SkipReason[]).map((k) => (
          <button key={k} type="button" onClick={() => onSkip(k)} data-dns={k} aria-pressed={skip === k}
            className={cn("flex-1 h-11 rounded-xl border text-sm font-semibold transition", skip === k ? "border-line-strong bg-subtle text-ink" : "border-line text-muted hover:bg-subtle hover:text-ink")}>
            {SKIP_LABEL[k]}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Side leaderboard: the part being scored, updating as scores go in ---------- */

function Board({ part, entries, skipped, names, wide, current, scope, onScope, classLabel, onPick, onExpand }: {
  part: Section; entries: BoardEntry[]; skipped: { r: RosterRow; sk: SkipReason }[]; names: Level[]; wide: boolean; current: string | null;
  scope: "class" | "day"; onScope: (s: "class" | "day") => void; classLabel: string; onPick: (pid: string) => void; onExpand: () => void;
}) {
  const opts = levelOptions(names);
  // a one-level gym (or a lift) is one list
  const levels = part.score !== "load" && (opts.length > 1 || new Set(entries.map((e) => e.division)).size > 1);
  // levels offered today, plus a removed one that still has scores here
  const cols = [...opts, ...[...new Set(entries.map((e) => e.division))].filter((d) => d && !opts.some((o) => o.key === d)).map((d) => ({ key: d, label: levelName(names, d) }))];
  // full screen shows every level as its own column (even an empty one); the side strip only lists levels with scores
  const groups = levels ? cols.map((o) => ({ key: o.key, label: o.label, list: entries.filter((e) => e.division === o.key) })).filter((g) => wide || g.list.length)
    : [{ key: "all", label: "", list: entries }];
  const short = (name: string, first: string) => { const last = name.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).slice(1).pop(); return last ? `${first} ${last[0].toUpperCase()}.` : first; };
  return (
    <div data-testid="kiosk-board" data-scope={scope} data-wide={wide ? "1" : undefined}>
      {!wide && (
        <div className="flex items-center gap-2">
          <h2 className="text-xs uppercase tracking-[0.18em] text-muted">Leaderboard</h2>
          <LiveDot className="text-xs normal-case tracking-normal" />
          <span className="ml-auto text-xs text-muted truncate">{sectionLabel(part)}</span>
          <button type="button" onClick={onExpand} className="-mr-1 h-8 w-8 shrink-0 grid place-items-center rounded-full text-muted hover:bg-subtle" aria-label="Full-screen leaderboard" title="Full screen" data-testid="board-expand"><Maximize2 size={15} /></button>
        </div>
      )}
      {/* this class only, or everyone who did the workout today */}
      <div className={cn("grid grid-cols-2 rounded-full bg-subtle p-0.5", wide ? "max-w-sm" : "mt-2")} role="radiogroup" aria-label="Whose scores">
        {([["class", classLabel ? `${classLabel} class` : "This class"], ["day", "All day"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={scope === k} onClick={() => onScope(k)} data-board-scope={k}
            className={cn("rounded-full px-2 font-semibold truncate transition", wide ? "h-11 text-sm" : "h-9 text-xs", scope === k ? "bg-surface text-ink shadow-sm" : "text-muted")}>{l}</button>
        ))}
      </div>
      {entries.length === 0 && !(wide && levels) && <p className="mt-3 text-sm text-muted">{scope === "day" ? "No scores yet today." : "Scores show up here as you enter them."}</p>}
      <div className={cn(wide && (levels ? cn("mt-5 grid gap-x-6 gap-y-5", BOARD_COLS[Math.min(6, groups.length)]) : "mt-5 md:columns-2 lg:columns-3 gap-x-6"))}>
        {groups.map((g) => (
          <div key={g.key} className={cn(wide ? "min-w-0" : "mt-3", wide && levels && "rounded-3xl border border-line bg-surface p-3")} data-board-col={g.key}>
            {levels && (
              <p className={cn("font-semibold uppercase tracking-wider text-muted", wide ? "flex items-baseline px-2 pt-1 pb-2 text-xs" : "mb-1 text-[11px]")}>
                {g.label}{wide && <span className="ml-auto tabular-nums normal-case tracking-normal font-medium">{g.list.length || ""}</span>}
              </p>
            )}
            {wide && levels && !g.list.length && <p className="px-2 pb-2 text-sm text-muted">No scores yet.</p>}
            <ol className={wide ? "space-y-1" : "space-y-px"}>
              {g.list.map((e, i) => (
                <li key={e.pid} className="kiosk-fade break-inside-avoid">
                  <button type="button" onClick={() => e.inClass && onPick(e.pid)} data-board-row={e.pid} data-in-class={e.inClass ? "1" : "0"} aria-current={current === e.pid ? "true" : undefined}
                    className={cn("w-full flex items-center rounded-xl text-left", wide ? "gap-3 px-2 py-1.5" : "gap-2 px-1.5 py-1",
                      current === e.pid ? "bg-brand-soft" : e.inClass ? "hover:bg-subtle" : "cursor-default")}>
                    <span className={cn("shrink-0 grid place-items-center rounded-full font-bold tabular-nums", wide ? "h-8 w-8 text-sm" : "h-5 w-5 text-[11px]", i === 0 ? "bg-brand text-brand-fg" : "bg-subtle text-muted")}>{i + 1}</span>
                    <BigAvatar name={e.name} src={e.photo} size={wide ? 36 : 24} />
                    <span className={cn("flex-1 min-w-0 truncate", wide ? "text-base" : "text-sm")}>
                      <span className={e.inClass ? "font-medium" : "text-muted"}>{short(e.name, e.first)}</span>
                      {scope === "day" && !e.inClass && e.at && <span className="ml-1.5 text-[11px] text-muted tabular-nums">{e.at}</span>}
                    </span>
                    {e.is_pr && <Trophy size={wide ? 16 : 13} className="shrink-0 text-amber-600" aria-label="PR" />}
                    <span className={cn("shrink-0 font-semibold tabular-nums", wide ? "text-lg" : "text-sm")} data-board-score>{e.display.replace(/^Capped: /, "Cap ")}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      {skipped.length > 0 && (
        <p className={cn("border-t border-line pt-2 text-muted", wide ? "mt-5 text-sm" : "mt-3 text-xs")} data-testid="board-skipped">
          Did not score: {skipped.map(({ r }) => short(r.name, r.first_name)).join(", ")}
        </p>
      )}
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
        <Search size={17} className="absolute left-3.5 top-3.5 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={person ? "Someone else?" : "Type a name"} aria-label="Search members" autoFocus={!person}
          className="h-12 w-full rounded-2xl border border-line bg-surface pl-10 pr-3 text-base outline-none focus:border-brand" data-testid="pr-search" />
        {hits.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full rounded-2xl border border-line bg-surface shadow-[var(--shadow-float)] overflow-hidden divide-y divide-line">
            {hits.slice(0, 6).map((h) => (
              <li key={h.person_id}><button type="button" onClick={() => onPick(h)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-subtle"><BigAvatar name={h.name} src={h.photo} size={32} /><span className="font-medium">{h.name}</span></button></li>
            ))}
          </ul>
        )}
      </div>

      {person && !list && pending && <p className="flex items-center gap-2 text-muted"><Loader2 size={16} className="animate-spin" />Loading PRs…</p>}
      {person && list && (lifts.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-5 text-center text-muted">No lifts logged yet. Type a max below to get percentages.</p>
      ) : (
        <ul className="space-y-2" data-testid="pr-list">
          {lifts.map((k) => {
            const rows = list.filter((p) => p.lift === k).sort((x, y) => x.reps - y.reps);
            const m = maxOf(list, k);
            return (
              <li key={k}>
                <button type="button" onClick={() => { setSel(k); setCustom(""); }} data-pr-lift={k} aria-pressed={shown === k}
                  className={cn("w-full rounded-2xl border px-4 py-3 text-left transition", shown === k ? "border-brand bg-brand-soft" : "border-line bg-surface")}>
                  <span className="flex items-baseline gap-2">
                    <span className="font-semibold flex-1 truncate">{liftLabel(k)}{k === todayLift && <span className="ml-1.5 text-[10px] uppercase tracking-wider text-brand-strong">Today</span>}</span>
                    {m && <span className="text-2xl font-bold tabular-nums" data-pr-max>{m.est ? "≈" : ""}{+m.w.toFixed(1)} lb</span>}
                  </span>
                  <span className="block text-xs text-muted truncate">{rows.map((r) => `${r.reps === 1 ? "1RM" : `${r.reps}RM`} ${+r.weight.toFixed(1)}`).join(" · ")}{m?.est ? " · ≈ estimated max" : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ))}

      {person && list && (
        <div className="rounded-2xl border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-brand-strong" />
            <h3 className="font-semibold flex-1">{shown ? liftLabel(shown) : "Percentages"}</h3>
            <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={mx ? String(+mx.w.toFixed(1)) : "Max (lb)"} aria-label="One rep max"
              className="h-10 w-28 rounded-xl border border-line bg-bg px-3 text-right tabular-nums outline-none focus:border-brand" />
          </div>
          {base > 0 ? (
            <div className="grid grid-cols-4 gap-1.5" data-testid="pct-table">
              {PCT_STEPS.map((p) => (
                <div key={p} className={cn("rounded-xl py-2 text-center", pcts.includes(p) ? "bg-brand text-brand-fg" : "bg-subtle")}>
                  <div className={cn("text-[11px]", pcts.includes(p) ? "opacity-80" : "text-muted")}>{p}%</div>
                  <div className="text-lg font-bold tabular-nums">{round5((base * p) / 100)}</div>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted">Type a max to see the percentages.</p>}
          <p className="text-xs text-muted">{pcts.length ? "Highlighted: the percentages in today's workout. " : ""}Rounded to the nearest 5 lb.</p>
        </div>
      )}
    </div>
  );
}


/* A tap on the date opens the calendar. Desktop and tablet Chrome only open it from the
   small calendar icon, so ask the browser for the picker directly; phones that open it
   on tap anyway just ignore the second request. */
function openPicker(el: HTMLInputElement) {
  try { el.showPicker?.(); } catch { el.focus(); }
}

const KIOSK_CSS = `
.kiosk .kiosk-progress { animation: kiosk-progress 1.2s ease-out forwards; }
@keyframes kiosk-progress { from { width: 0; } to { width: 85%; } }
.kiosk .kiosk-live { animation: kiosk-live 1.4s ease-in-out infinite; }
@keyframes kiosk-live { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
.kiosk .kiosk-pop { animation: kiosk-pop .45s cubic-bezier(.2,1.6,.4,1) both; }
@keyframes kiosk-pop { from { transform: scale(0) rotate(-30deg); } to { transform: scale(1) rotate(0); } }
.kiosk .kiosk-in { animation: kiosk-flash .6s ease-out; }
@keyframes kiosk-flash { 0% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--brand) 45%, transparent); } 100% { box-shadow: 0 0 0 18px transparent; } }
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

// literal class names so Tailwind keeps them
const BOARD_COLS: Record<number, string> = { 1: "", 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-2 xl:grid-cols-4", 5: "md:grid-cols-3", 6: "md:grid-cols-3" };
