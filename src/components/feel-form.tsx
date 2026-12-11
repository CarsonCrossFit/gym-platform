"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { saveWellness } from "@/lib/community-actions";
import { PAIN_AREAS } from "@/lib/pain";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

const SCALES = [
  { key: "energy", label: "Energy", low: "Drained", high: "Full tank" },
  { key: "sleep", label: "Sleep last night", low: "Poor", high: "Great" },
  { key: "soreness", label: "Soreness", low: "None", high: "Very sore" },
] as const;
export type Feel = { energy: number | null; sleep: number | null; soreness: number | null; note: string; pain: string[] };

/**
 * "How are you feeling?" Every part is optional: tap what you like, flag any pain, add a note. Coaches see it on the class roster.
 * Saved per class day (one check-in a day covers every class that day).
 */
export function FeelForm({ personId, onDate, initial, onSaved, compact = false }: { personId: string; onDate: string; initial: Feel | null; onSaved?: () => void; compact?: boolean }) {
  const [v, setV] = useState<Feel>(initial ?? { energy: null, sleep: null, soreness: null, note: "", pain: [] });
  const [hurts, setHurts] = useState(!!initial?.pain.length);
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const any = v.energy || v.sleep || v.soreness || v.pain.length || v.note.trim();
  return (
    <div className="space-y-3" data-testid="wellness-form">
      {SCALES.map((s) => (
        <div key={s.key}>
          <div className="text-sm font-medium mb-1">{s.label}</div>
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5" role="radiogroup" aria-label={s.label}>
            <span className="max-sm:hidden text-xs text-muted w-16">{s.low}</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={v[s.key] === n} aria-label={`${s.label} ${n}`}
                onClick={() => setV((x) => ({ ...x, [s.key]: x[s.key] === n ? null : n }))}
                className={cn("h-11 min-w-11 max-sm:min-w-0 max-sm:flex-1 rounded-lg border text-sm font-semibold tabular-nums", v[s.key] === n ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>{n}</button>
            ))}
            <span className="max-sm:hidden text-xs text-muted w-16 text-right">{s.high}</span>
          </div>
          <div className="sm:hidden mt-1 flex justify-between gap-2 text-xs text-muted"><span>{s.low}</span><span className="text-right">{s.high}</span></div>
        </div>
      ))}
      <div>
        <div className="text-sm font-medium mb-1">Any pain or injury?</div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Any pain or injury?">
          {([[false, "No"], [true, "Yes"]] as const).map(([k, l]) => (
            <button key={l} type="button" role="radio" aria-checked={hurts === k} onClick={() => { setHurts(k); if (!k) setV((x) => ({ ...x, pain: [] })); }}
              className={cn("h-11 rounded-lg border text-sm font-medium", hurts === k ? "bg-ink text-white border-ink" : "bg-surface border-line")}>{l}</button>
          ))}
        </div>
        {hurts && (
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="pain-areas">
            {PAIN_AREAS.map(([k, l]) => {
              const on = v.pain.includes(k);
              return <button key={k} type="button" aria-pressed={on} data-pain={k} onClick={() => setV((x) => ({ ...x, pain: on ? x.pain.filter((p) => p !== k) : [...x.pain, k] }))}
                className={cn("h-10 px-3 rounded-full border text-sm", on ? "bg-red-50 border-red-300 text-red-800 font-medium" : "bg-surface border-line")}>{l}</button>;
            })}
          </div>
        )}
      </div>
      <input value={v.note} onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} maxLength={280} placeholder={hurts ? "What happened? What should your coach avoid?" : "Anything your coach should know? (optional)"} aria-label="Note for your coach"
        className="w-full h-11 rounded-lg border border-line bg-surface px-3 text-base sm:text-sm" />
      <div className={cn("flex items-center gap-3", compact && "flex-col items-stretch")}>
        <Button size={compact ? "lg" : "md"} disabled={pending || !any} onClick={() => start(async () => { const r = await saveWellness(personId, onDate, v); setState(r); if (!r.error) onSaved?.(); })}>
          {pending && <Loader2 size={16} className="animate-spin" />}{initial ? "Update" : "Send to my coach"}
        </Button>
        {state && (state.error ? <span className="text-sm text-red-600" role="alert">{state.error}</span> : <span className="text-sm text-emerald-700" role="status">{state.ok}</span>)}
      </div>
    </div>
  );
}
