"use client";
import { useState, useTransition } from "react";
import { Button, Input } from "@/components/ui";
import { logScore, deleteScore } from "@/lib/workout-actions";
import { levelOptions, levelName, scoreHint, cappedParts, type Level, type ScoreType } from "@/lib/workouts";
import { cn } from "@/lib/utils";
import { Loader2, Trophy, Pencil, PartyPopper, StickyNote } from "lucide-react";

export type Mine = { id: string; section: number; display: string; division: string; note: string | null; is_pr: boolean; prev_display: string | null };

/** Log (or change) a score for one part of the workout. A PR gets a celebration. */
export function ScoreLogger({ workoutId, section, score, personId, mine, canLog, who, names, onSaved }: {
  workoutId: string; section: number; score: ScoreType; personId: string; mine: Mine | null; canLog: boolean; who: string | null; names: Level[];
  /** Called after a save (the coach kiosk closes its sheet and moves on). */
  onSaved?: (r: { pr: boolean; display: string }) => void;
}) {
  const [editing, setEditing] = useState(!mine);
  const [noteOnly, setNoteOnly] = useState(false);
  // a lift (weight) is just the lift: no Advanced / Intermediate / Beginner
  const opts = levelOptions(names), top = opts[0]?.key ?? "rx";
  // one level: nothing to pick
  const levels = score !== "load" && opts.length > 1;
  const wasCapped = cappedParts(mine?.display);
  const [raw, setRaw] = useState(wasCapped ? "" : mine?.display.replace(/ lb$| reps$| rounds$/, "").replace(" + ", "+") ?? "");
  // "for time" only: didn't finish under the cap -> rounds + reps done
  const [capped, setCapped] = useState(!!wasCapped);
  // AMRAP (rounds + reps) and a capped "for time" both use two number boxes: Rounds and + Reps
  const rr = score === "rounds_reps" && mine ? (mine.display.match(/^(\d+)(?: \+ (\d+)| rounds)$/) ?? null) : null;
  const [capR, setCapR] = useState(wasCapped?.rounds ?? rr?.[1] ?? "");
  const [capReps, setCapReps] = useState(wasCapped?.reps ?? rr?.[2] ?? "");
  const isCap = score === "time" && capped;
  const twoBoxes = isCap || score === "rounds_reps";
  const entry = isCap ? `cap${capR.trim() || "0"}+${capReps.trim() || "0"}` : score === "rounds_reps" ? `${capR.trim() || "0"}+${capReps.trim() || "0"}` : raw;
  const ready = twoBoxes ? !!(capR.trim() || capReps.trim()) : !!raw.trim();
  const [division, setDivision] = useState(mine?.division ?? top);
  const [note, setNote] = useState(mine?.note ?? "");
  const [msg, setMsg] = useState<{ error?: string } | null>(null);
  const [party, setParty] = useState<{ display: string; previous: string | null } | null>(null);
  const [pending, start] = useTransition();
  if (!canLog) return <p className="text-sm text-muted">You can log your score on the day.</p>;

  const save = (justNote = false) => start(async () => {
    const r = await logScore(workoutId, section, personId, score, justNote && mine ? (wasCapped ? `cap${wasCapped.rounds || "0"}+${wasCapped.reps || "0"}` : raw) : entry, levels ? division : top, note.trim());
    if (r.error) { setMsg(r); return; }
    setMsg(null); setEditing(false); setNoteOnly(false);
    if (r.pr && !justNote) setParty({ display: r.display!, previous: r.previous ?? null });
    onSaved?.({ pr: !!r.pr && !justNote, display: r.display ?? "" });
  });

  if (!editing && mine) {
    return (
      <div className="space-y-2">
        {party && <PrBanner display={party.display} previous={party.previous} who={who} />}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm text-muted whitespace-nowrap">{who ? `${who}'s score` : "Your score"}</span>
          <span className="font-bold text-lg whitespace-nowrap">{mine.display}</span>
          {levels && <span className="text-xs font-semibold text-muted">{levelName(names, mine.division)}</span>}
          {mine.is_pr && !party && <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 whitespace-nowrap"><Trophy size={14} />PR{mine.prev_display ? ` (was ${mine.prev_display})` : ""}</span>}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => { setEditing(true); setParty(null); }}><Pencil size={14} />Change</Button>
        </div>
        {noteOnly ? (
          <div className="flex gap-2" data-note-editor>
            <Input autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="Weights used, scaling, how it felt…" aria-label="Note" className="min-w-0 flex-1"
              onKeyDown={(e) => { if (e.key === "Enter") save(true); if (e.key === "Escape") { setNote(mine.note ?? ""); setNoteOnly(false); } }} />
            <Button onClick={() => save(true)} disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Save</Button>
          </div>
        ) : mine.note ? (
          <button type="button" onClick={() => setNoteOnly(true)} className="flex w-full items-start gap-2 rounded-lg bg-ink/5 px-3 py-2 text-left text-sm" data-note aria-label="Edit note">
            <StickyNote size={15} className="mt-0.5 shrink-0 text-muted" /><span className="flex-1 break-words">{mine.note}</span><Pencil size={13} className="mt-1 shrink-0 text-muted" />
          </button>
        ) : (
          <button type="button" onClick={() => setNoteOnly(true)} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink" data-add-note>
            <StickyNote size={15} />Add a note
          </button>
        )}
        {msg?.error && <p className="text-sm text-red-600" role="alert">{msg.error}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2" data-logger={section}>
      <div className="flex gap-2">
        {twoBoxes ? (
          <div className="flex min-w-0 flex-1 gap-2" data-capped-inputs data-rounds-reps>
            <Input value={capR} onChange={(e) => setCapR(e.target.value.replace(/\D/g, ""))} placeholder="Rounds" aria-label={isCap ? "Rounds finished" : "Rounds"} inputMode="numeric" className="min-w-0 flex-1" onKeyDown={(e) => e.key === "Enter" && ready && save()} />
            <Input value={capReps} onChange={(e) => setCapReps(e.target.value.replace(/\D/g, ""))} placeholder="+ Reps" aria-label="Extra reps" inputMode="numeric" className="min-w-0 flex-1" onKeyDown={(e) => e.key === "Enter" && ready && save()} />
          </div>
        ) : (
          <Input value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={scoreHint({ score } as never)} aria-label="Score" inputMode={score === "time" ? "text" : "decimal"} className="min-w-0 flex-1" onKeyDown={(e) => e.key === "Enter" && save()} />
        )}
        <Button onClick={() => save()} disabled={pending || !ready}>{pending && <Loader2 size={16} className="animate-spin" />}{mine ? "Save" : "Log score"}</Button>
      </div>
      {score === "time" && (
        <label className="flex min-h-11 items-center gap-2 text-sm" data-capped-toggle>
          <input type="checkbox" checked={capped} onChange={(e) => setCapped(e.target.checked)} className="h-5 w-5 accent-current" />
          Didn&apos;t finish before the cap
          {isCap && <span className="text-muted">· rounds + reps done</span>}
        </label>
      )}
      {levels && <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Level">
        {opts.map((d) => (
          <button key={d.key} type="button" role="radio" aria-checked={division === d.key} onClick={() => setDivision(d.key)}
            className={cn("h-8 px-3 rounded-full text-xs font-semibold border", division === d.key ? "bg-ink text-white border-ink" : "border-line bg-surface")}>{d.label}</button>
        ))}
      </div>}
      <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)" maxLength={280} className="text-base" aria-label="Note" />
      {msg?.error && <p className="text-sm text-red-600" role="alert">{msg.error}</p>}
      {mine && <div className="flex gap-3"><button className="text-sm text-muted hover:underline" onClick={() => setEditing(false)}>Keep {mine.display}</button><button className="text-sm text-red-700 hover:underline" onClick={() => start(async () => { await deleteScore(mine.id); })}>Remove score</button></div>}
    </div>
  );
}

export function PrBanner({ display, previous, who }: { display: string; previous: string | null; who?: string | null }) {
  return (
    <div className="rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-white p-4 flex items-center gap-3 animate-[pop_.5s_ease-out]" role="status" data-testid="pr-banner">
      <PartyPopper size={32} />
      <div>
        <p className="text-xl font-black">New PR{who ? ` for ${who}` : ""}! {display}</p>
        {previous && <p className="text-sm opacity-90">Your old best was {previous}. Nice work.</p>}
      </div>
    </div>
  );
}
