"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { saveWellness } from "@/lib/community-actions";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

const SCALES = [
  { key: "energy", label: "Energy", low: "Drained", high: "Full tank" },
  { key: "sleep", label: "Sleep last night", low: "Poor", high: "Great" },
  { key: "soreness", label: "Soreness", low: "None", high: "Very sore" },
] as const;
type V = { energy: number; sleep: number; soreness: number; note: string };

/** "How are you feeling today?" Three taps and an optional note; coaches see it on the class roster. */
export function WellnessForm({ personId, today, initial }: { personId: string; today: string; initial: V | null }) {
  const [v, setV] = useState<V>(initial ?? { energy: 0, sleep: 0, soreness: 0, note: "" });
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3" data-testid="wellness-form">
      {SCALES.map((s) => (
        <div key={s.key}>
          <div className="text-sm font-medium mb-1">{s.label}</div>
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5" role="radiogroup" aria-label={s.label}>
            <span className="max-sm:hidden text-xs text-muted w-16">{s.low}</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={v[s.key] === n} aria-label={`${s.label} ${n}`}
                onClick={() => setV((x) => ({ ...x, [s.key]: n }))}
                className={cn("h-11 min-w-11 max-sm:min-w-0 max-sm:flex-1 rounded-lg border text-sm font-semibold tabular-nums", v[s.key] === n ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>{n}</button>
            ))}
            <span className="max-sm:hidden text-xs text-muted w-16 text-right">{s.high}</span>
          </div>
          <div className="sm:hidden mt-1 flex justify-between gap-2 text-xs text-muted"><span>{s.low}</span><span className="text-right">{s.high}</span></div>
        </div>
      ))}
      <input value={v.note} onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} maxLength={280} placeholder="Anything your coach should know? (optional)" aria-label="Note for your coach"
        className="w-full h-10 rounded-lg border border-line bg-surface px-3 text-sm" />
      <div className="flex items-center gap-3">
        <Button disabled={pending || !v.energy || !v.sleep || !v.soreness} onClick={() => start(async () => setState(await saveWellness(personId, today, v)))}>
          {pending && <Loader2 size={16} className="animate-spin" />}{initial ? "Update" : "Save"}
        </Button>
        {state && (state.error ? <span className="text-sm text-red-600" role="alert">{state.error}</span> : <span className="text-sm text-emerald-700" role="status">{state.ok}</span>)}
      </div>
    </div>
  );
}
