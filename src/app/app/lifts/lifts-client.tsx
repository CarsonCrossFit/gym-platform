"use client";
import { useState, useTransition } from "react";
import { Button, Input, Select } from "@/components/ui";
import { LIFTS, percentTable } from "@/lib/workouts";
import { logLift } from "@/lib/workout-actions";
import { PrBanner } from "../workout/score-logger";
import { Loader2 } from "lucide-react";

export function LiftLogger({ personId, today }: { personId: string; today: string }) {
  const [lift, setLift] = useState("back_squat");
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
export function PercentCalc({ maxes }: { maxes: Record<string, number> }) {
  const first = LIFTS.find((l) => maxes[l.key] > 0)?.key ?? "back_squat";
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
            <div key={r.pct} className="rounded-xl border border-line py-2">
              <div className="text-xs text-muted">{r.pct}%</div>
              <div className="font-bold tabular-nums">{r.load}</div>
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-muted">Enter a max to see your percentages.</p>}
    </div>
  );
}
