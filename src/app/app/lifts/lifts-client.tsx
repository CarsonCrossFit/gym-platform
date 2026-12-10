"use client";
import { useState, useTransition } from "react";
import { Button, Input, Select } from "@/components/ui";
import { LIFTS, percentTable } from "@/lib/workouts";
import { logLift } from "@/lib/workout-actions";
import { PrBanner } from "../workout/score-logger";
import { Loader2, Search, X } from "lucide-react";

export function LiftLogger({ personId, today, initial }: { personId: string; today: string; initial?: string }) {
  const [lift, setLift] = useState(initial && LIFTS.some((l) => l.key === initial) ? initial : "back_squat");
  const [reps, setReps] = useState("1");
  const [weight, setWeight] = useState("");
  const [date, setDate] = useState(today);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [pr, setPr] = useState<{ display: string; previous: string | null } | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await logLift(personId, lift, Number(reps), Number(weight), date);
    setMsg(r.error ? r : { ok: r.ok });
    setPr(r.pr ? { display: `${weight} lb`, previous: r.previous != null ? `${+Number(r.previous).toFixed(1)} lb` : null } : null);
    if (!r.error) setWeight("");
  });
  return (
    <div className="space-y-2">
      {pr && <PrBanner display={pr.display} previous={pr.previous} />}
      <div className="grid grid-cols-2 gap-2">
        <Select value={lift} onChange={(e) => setLift(e.target.value)} aria-label="Lift">{LIFTS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select>
        <Select value={reps} onChange={(e) => setReps(e.target.value)} aria-label="Reps">{[1, 2, 3, 5, 8, 10].map((n) => <option key={n} value={n}>{n === 1 ? "1 rep (max)" : `${n} reps`}</option>)}</Select>
        <Input value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" placeholder="Weight (lb)" aria-label="Weight in pounds" />
        <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
      </div>
      <Button onClick={save} disabled={pending || !weight} className="w-full">{pending && <Loader2 size={16} className="animate-spin" />}Log lift</Button>
      {msg?.error && <p className="text-sm text-red-600" role="alert">{msg.error}</p>}
      {msg?.ok && !pr && <p className="text-sm text-emerald-700" role="status">{msg.ok}</p>}
    </div>
  );
}

/** Pick a lift (uses your 1RM) or type any number; shows the loads rounded to 5 lb. */
export function PercentCalc({ maxes, initial }: { maxes: Record<string, number>; initial?: string }) {
  const first = initial && maxes[initial] > 0 ? initial : LIFTS.find((l) => maxes[l.key] > 0)?.key ?? "back_squat";
  const [lift, setLift] = useState<string>(first);
  const [max, setMax] = useState(String(maxes[first] || ""));
  const n = Number(max);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Select value={lift} onChange={(e) => { setLift(e.target.value); if (maxes[e.target.value]) setMax(String(maxes[e.target.value])); }} aria-label="Lift for calculator">
          {LIFTS.map((l) => <option key={l.key} value={l.key}>{l.label}{maxes[l.key] ? ` (${maxes[l.key]})` : ""}</option>)}
        </Select>
        <Input value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" placeholder="1-rep max (lb)" aria-label="One rep max" />
      </div>
      {n > 0 && n < 2000 ? (
        <div className="grid grid-cols-5 gap-2 text-center" data-testid="pct-table">
          {percentTable(n).map((r) => (
            <div key={r.pct} className="rounded-lg bg-subtle py-2">
              <div className="text-xs text-muted">{r.pct}%</div>
              <div className="font-bold tabular-nums">{r.load}</div>
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-muted">Enter a max to see your percentages.</p>}
    </div>
  );
}

/** "Find a lift or workout": filters the lists on this page as you type (no round trip). */
export function PrSearch() {
  const [v, setV] = useState("");
  const [none, setNone] = useState(false);
  const run = (q: string) => {
    setV(q);
    const t = q.trim().toLowerCase();
    const root = document.querySelector("[data-prs]");
    if (!root) return;
    let shown = 0;
    root.querySelectorAll<HTMLElement>("[data-find]").forEach((el) => {
      const hit = !t || (el.dataset.find ?? "").toLowerCase().includes(t);
      el.hidden = !hit;
      if (hit) shown++;
    });
    root.querySelectorAll<HTMLElement>("[data-find-section]").forEach((s) => {
      s.hidden = !!t && !s.querySelector("[data-find]:not([hidden])");
    });
    root.querySelectorAll<HTMLElement>("[data-hide-when-searching]").forEach((s) => { s.hidden = !!t; });
    setNone(!!t && shown === 0);
  };
  return (
    <div>
      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input type="search" inputMode="search" enterKeyHint="search" value={v} onChange={(e) => run(e.target.value)} aria-label="Find a lift or workout"
          placeholder="Find a lift or workout (squat, Fran...)" autoComplete="off" autoCorrect="off" spellCheck={false}
          className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-11 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 [&::-webkit-search-cancel-button]:hidden" />
        {v && <button type="button" onClick={() => run("")} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center text-muted"><X size={18} /></button>}
      </div>
      {none && <p role="status" className="mt-3 rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">Nothing called &ldquo;{v.trim()}&rdquo; yet. Log it below and it shows up here.</p>}
    </div>
  );
}
