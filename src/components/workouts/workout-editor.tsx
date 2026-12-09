"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { SECTION_KINDS, SCORE_TYPES, LIFTS, emptySection, type Section, type SectionKind, type ScoreType } from "@/lib/workouts";
import { saveWorkout, deleteWorkout, copyWorkout } from "@/lib/workout-actions";
import { ArrowDown, ArrowUp, Plus, Trash2, Loader2, Copy } from "lucide-react";

export type EditorWorkout = {
  id: string | null; program_key: string; day: string; title: string; sections: Section[]; benchmark: string; notes: string;
  is_published: boolean; visible_from: string | null;
};

/** Build or edit a day's workout: parts (warm-up, strength, WOD...), how each is scored, scaling, and coach-only notes. */
export function WorkoutEditor({ w, back, releaseHour, nextDay }: { w: EditorWorkout; back: string; releaseHour: number; nextDay: string }) {
  const router = useRouter();
  const [title, setTitle] = useState(w.title);
  const [sections, setSections] = useState<Section[]>(w.sections.length ? w.sections : [emptySection("warmup"), emptySection("strength"), emptySection("wod")]);
  const [benchmark, setBenchmark] = useState(w.benchmark);
  const [notes, setNotes] = useState(w.notes);
  const [published, setPublished] = useState(w.is_published);
  const [release, setRelease] = useState<"evening" | "now" | "custom">(w.visible_from ? "custom" : "evening");
  const [releaseAt, setReleaseAt] = useState(w.visible_from ? w.visible_from.slice(0, 16) : "");
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<Section>) => setSections((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => setSections((s) => { const c = [...s]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x); return c; });
  const hour = releaseHour > 12 ? `${releaseHour - 12} PM` : releaseHour === 12 ? "noon" : `${releaseHour} AM`;

  const save = () => start(async () => {
    const r = await saveWorkout({ id: w.id, program_key: w.program_key, day: w.day, title, sections, benchmark, notes, is_published: published, release, release_at: releaseAt });
    setState(r);
    if (r.ok) router.push(back);
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name (optional)"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Heavy day" /></Field>
        <Field label="Benchmark name" hint="Only for repeat tests like Fran or the Foundations 7-min. Scores get compared over time.">
          <Input value={benchmark} onChange={(e) => setBenchmark(e.target.value)} placeholder="Fran" list="benchmarks" />
          <datalist id="benchmarks"><option value="Fran" /><option value="Grace" /><option value="Cindy" /><option value="Helen" /><option value="Foundations 7-min" /></datalist>
        </Field>
      </div>

      {sections.map((s, i) => (
        <div key={i} className="rounded-2xl border border-line p-4 space-y-3 bg-surface" data-part={i}>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Part" className="w-36">
              <Select value={s.kind} onChange={(e) => set(i, { kind: e.target.value as SectionKind })} aria-label={`Part ${i + 1} type`}>{SECTION_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select>
            </Field>
            <Field label="Heading (optional)" className="flex-1 min-w-40"><Input value={s.title} onChange={(e) => set(i, { title: e.target.value })} placeholder={s.kind === "wod" ? "Fran" : ""} /></Field>
            <div className="flex gap-1 ml-auto">
              <Button type="button" size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></Button>
              <Button type="button" size="sm" variant="ghost" aria-label="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></Button>
              <Button type="button" size="sm" variant="ghost" aria-label="Remove part" onClick={() => setSections((x) => x.filter((_, j) => j !== i))}><Trash2 size={16} /></Button>
            </div>
          </div>
          <Textarea rows={4} value={s.body} onChange={(e) => set(i, { body: e.target.value })} placeholder={s.kind === "wod" ? "21-15-9\nThrusters 95/65\nPull-ups" : "What to do"} aria-label={`Part ${i + 1} workout`} className="py-2" />
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label="Score">
              <Select value={s.score} onChange={(e) => set(i, { score: e.target.value as ScoreType })} aria-label={`Part ${i + 1} score`}>{SCORE_TYPES.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select>
            </Field>
            {s.score === "load" && (
              <>
                <Field label="Lift (for PRs)">
                  <Select value={s.lift ?? ""} onChange={(e) => set(i, { lift: e.target.value || null })} aria-label={`Part ${i + 1} lift`}><option value="">None</option>{LIFTS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select>
                </Field>
                <Field label="Reps (1 = 1RM)"><Input inputMode="numeric" value={s.reps ?? ""} onChange={(e) => set(i, { reps: Number(e.target.value) || null })} placeholder="1" /></Field>
              </>
            )}
            {(s.score === "time" || s.score === "rounds_reps" || s.score === "reps") && (
              <Field label="Time cap (min)"><Input inputMode="numeric" value={s.cap_min ?? ""} onChange={(e) => set(i, { cap_min: Number(e.target.value) || null })} /></Field>
            )}
          </div>
          <Field label="Scaling (optional)"><Textarea rows={2} value={s.scaling ?? ""} onChange={(e) => set(i, { scaling: e.target.value })} placeholder="Scaled: 65/45, banded pull-ups" className="py-2" /></Field>
        </div>
      ))}
      <Button type="button" variant="outline" onClick={() => setSections((s) => [...s, emptySection("other")])}><Plus size={16} />Add a part</Button>

      <Field label="Coach notes" hint="Only coaches and staff see these: timing, cues, setup."><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className="py-2" /></Field>

      <div className="rounded-2xl border border-line p-4 space-y-2">
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={published} onChange={(e) => setPublished(e.target.checked)} />Post it for members</label>
        {published && (
          <div className="flex flex-wrap gap-2 items-center text-sm">
            <span className="text-muted">Members see it</span>
            <Select value={release} onChange={(e) => setRelease(e.target.value as typeof release)} className="w-auto h-9" aria-label="When members see it">
              <option value="evening">the night before at {hour}</option>
              <option value="now">right away</option>
              <option value="custom">at a time I pick</option>
            </Select>
            {release === "custom" && <Input type="datetime-local" value={releaseAt} onChange={(e) => setReleaseAt(e.target.value)} className="w-auto h-9" />}
          </div>
        )}
      </div>

      <Result state={state} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Save workout</Button>
        {w.id && <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await copyWorkout(w.id!, nextDay); setState(r.ok ? { ok: `Copied to the next day.` } : r); })}><Copy size={16} />Copy to next day</Button>}
        {w.id && <Button variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await deleteWorkout(w.id!); if (r.ok) router.push(back); else setState(r); })}><Trash2 size={16} />Delete</Button>}
      </div>
    </div>
  );
}
