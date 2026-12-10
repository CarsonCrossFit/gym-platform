"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea, Badge } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { ask } from "@/components/confirm";
import {
  SECTION_KINDS, SCORE_TYPES, LIFTS, FORMATS, levelOptions, DEFAULT_LEVEL_NAMES, type LevelNames, emptySection, formatOf, minutesLabel, scoreHint, hasLevels,
  type Section, type SectionKind, type ScoreType, type Format,
} from "@/lib/workouts";
import { saveWorkout, deleteWorkout, copyWorkout, saveTemplate, deleteTemplate, type Template } from "@/lib/workout-actions";
import { ArrowDown, ArrowUp, Plus, Trash2, Loader2, Copy, CopyPlus, BookmarkPlus, FolderOpen, Tv, X } from "lucide-react";

export type EditorWorkout = {
  id: string | null; program_key: string; day: string; title: string; sections: Section[]; benchmark: string; notes: string;
  is_published: boolean; visible_from: string | null;
};

type Naming = { kind: "section"; index: number } | { kind: "workout" } | null;

/**
 * Build or edit a day's workout from parts: tap a part type to add it, pick how it's run (AMRAP, EMOM...),
 * write Rx / Scaled / Foundations side by side, reuse saved parts and whole workouts, and see how members will score it.
 */
export function WorkoutEditor({ w, back, releaseHour, nextDay, templates: initialTemplates = [], names = DEFAULT_LEVEL_NAMES }: {
  names?: LevelNames;
  w: EditorWorkout; back: string; releaseHour: number; nextDay: string; templates?: Template[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(w.title);
  const [sections, setSections] = useState<Section[]>(w.sections.length ? w.sections : [emptySection("warmup"), emptySection("strength"), emptySection("wod")]);
  const [benchmark, setBenchmark] = useState(w.benchmark);
  const [notes, setNotes] = useState(w.notes);
  const [published, setPublished] = useState(w.is_published);
  const [release, setRelease] = useState<"evening" | "now" | "custom">(w.visible_from ? "custom" : "evening");
  const [releaseAt, setReleaseAt] = useState(w.visible_from ? w.visible_from.slice(0, 16) : "");
  const [templates, setTemplates] = useState<Template[]>(initialTemplates);
  const [levelsOpen, setLevelsOpen] = useState<boolean[]>(() => (w.sections.length ? w.sections : []).map(hasLevels));
  const [naming, setNaming] = useState<Naming>(null);
  const [tplName, setTplName] = useState("");
  const [showTemplates, setShowTemplates] = useState(false);
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();

  const set = (i: number, patch: Partial<Section>) => setSections((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => {
    const swap = <T,>(a: T[]) => { const c = [...a]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x); return c; };
    setSections(swap); setLevelsOpen(swap);
  };
  const insert = (parts: Section[], at = sections.length) => {
    setSections((s) => [...s.slice(0, at), ...parts, ...s.slice(at)]);
    setLevelsOpen((l) => [...l.slice(0, at), ...parts.map(hasLevels), ...l.slice(at)]);
  };
  const remove = (i: number) => { setSections((x) => x.filter((_, j) => j !== i)); setLevelsOpen((x) => x.filter((_, j) => j !== i)); };
  const setFormat = (i: number, f: Format) => {
    const def = formatOf(f).score;
    set(i, { format: f || null, ...(def ? { score: def as ScoreType } : {}) });
  };
  const hour = releaseHour > 12 ? `${releaseHour - 12} PM` : releaseHour === 12 ? "noon" : `${releaseHour} AM`;
  const partTemplates = templates.filter((t) => t.kind === "section");
  const dayTemplates = templates.filter((t) => t.kind === "workout");
  const clone = (s: Section): Section => JSON.parse(JSON.stringify(s));

  // Unticking "side by side" only hides the other levels; they are dropped when you save (after a check), so ticking it again brings them back.
  const finalSections = () => sections.map((s, i) => (levelsOpen[i] ? s : { ...s, levels: null, stack: null }));
  const hiddenLevels = sections.filter((s, i) => !levelsOpen[i] && hasLevels(s)).length;
  const save = async () => {
    if (hiddenLevels) {
      const ok = await ask({
        title: `Remove the ${names.scaled} and ${names.foundations} versions?`,
        body: `${hiddenLevels === 1 ? "One part has" : `${hiddenLevels} parts have`} "Separate versions" turned off, so saving removes the ${names.scaled} and ${names.foundations} text there. Tick "Separate versions" again to keep it.`,
        confirm: "Remove and save", cancel: "Keep them", danger: true,
      });
      if (!ok) { setLevelsOpen(sections.map((s, i) => levelsOpen[i] || hasLevels(s))); return; }
    }
    start(async () => {
      const r = await saveWorkout({ id: w.id, program_key: w.program_key, day: w.day, title, sections: finalSections(), benchmark, notes, is_published: published, release, release_at: releaseAt });
      setState(r);
      if (r.ok) router.push(back);
    });
  };

  const saveTpl = () => start(async () => {
    if (!naming) return;
    const data = naming.kind === "section" ? { sections: [finalSections()[naming.index]] } : { sections: finalSections(), title, benchmark, notes };
    const r = await saveTemplate(naming.kind, tplName, data);
    setState(r);
    if (r.template) {
      setTemplates((t) => [...t.filter((x) => !(x.kind === r.template!.kind && x.name === r.template!.name)), r.template!].sort((a, b) => a.name.localeCompare(b.name)));
      setNaming(null); setTplName("");
    }
  });

  const loadWorkoutTpl = (t: Template) => {
    const parts = t.data.sections.map(clone);
    setSections(parts); setLevelsOpen(parts.map(hasLevels));
    if (t.data.title) setTitle(t.data.title);
    if (t.data.benchmark) setBenchmark(t.data.benchmark);
    if (t.data.notes) setNotes(t.data.notes);
    setShowTemplates(false);
    setState({ ok: `Loaded “${t.name}”. Change anything, then save.` });
  };

  const nameBox = (
    <div className="flex flex-wrap items-end gap-2 rounded-xl bg-bg p-3" data-testid="template-name">
      <Field label={naming?.kind === "workout" ? "Name this whole workout" : "Name this part"} className="flex-1 min-w-48">
        <Input autoFocus value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder={naming?.kind === "workout" ? "Heavy Monday" : "Barbell warm-up"}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveTpl(); } }} aria-label="Template name" />
      </Field>
      <Button type="button" size="sm" onClick={saveTpl} disabled={pending}>Save template</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(null)}>Cancel</Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name (optional)"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Heavy day" /></Field>
        <Field label="Benchmark or Hero name" hint="Only for repeat tests like Fran, Murph or the Foundations 7-min. Scores get compared over time.">
          <Input value={benchmark} onChange={(e) => setBenchmark(e.target.value)} placeholder="Fran" list="benchmarks" />
          <datalist id="benchmarks">{["Fran", "Grace", "Cindy", "Helen", "Diane", "Isabel", "Karen", "Annie", "Murph", "DT", "Foundations 7-min"].map((b) => <option key={b} value={b} />)}</datalist>
        </Field>
      </div>

      {/* Whole-workout templates */}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setShowTemplates((v) => !v)} data-testid="templates-open"><FolderOpen size={16} />Templates{dayTemplates.length ? ` (${dayTemplates.length})` : ""}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setNaming({ kind: "workout" }); setTplName(title); }}><BookmarkPlus size={16} />Save whole workout as a template</Button>
      </div>
      {naming?.kind === "workout" && nameBox}
      {showTemplates && (
        <div className="rounded-2xl border border-line bg-surface p-3 space-y-2" data-testid="templates-list">
          {!dayTemplates.length ? <p className="text-sm text-muted">No saved workouts yet. Build one, then press “Save whole workout as a template”.</p> : dayTemplates.map((t) => (
            <div key={t.id} className="flex items-center gap-2 text-sm">
              <span className="font-medium">{t.name}</span>
              <span className="text-muted truncate">{t.data.sections.length} parts</span>
              <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => loadWorkoutTpl(t)}>Load</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Delete template ${t.name}`} onClick={() => start(async () => { const r = await deleteTemplate(t.id); setState(r); if (r.ok) setTemplates((x) => x.filter((y) => y.id !== t.id)); })}><Trash2 size={14} /></Button>
            </div>
          ))}
        </div>
      )}

      {sections.map((s, i) => {
        const f = formatOf(s.format);
        const minutes = minutesLabel(s);
        const lv = levelsOpen[i] ?? false;
        return (
          <div key={i} className="rounded-2xl border border-line p-4 space-y-3 bg-surface" data-part={i}>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Part" className="w-36">
                <Select value={s.kind} onChange={(e) => set(i, { kind: e.target.value as SectionKind })} aria-label={`Part ${i + 1} type`}>{SECTION_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select>
              </Field>
              <Field label="Heading (optional)" className="flex-1 min-w-40"><Input value={s.title} onChange={(e) => set(i, { title: e.target.value })} placeholder={s.kind === "wod" ? "Fran" : ""} aria-label={`Part ${i + 1} heading`} /></Field>
              <Field label="Format" className="w-40">
                <Select value={s.format ?? ""} onChange={(e) => setFormat(i, e.target.value as Format)} aria-label={`Part ${i + 1} format`}>{FORMATS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select>
              </Field>
              {minutes && (
                <Field label={minutes} className="w-32"><Input inputMode="numeric" value={s.cap_min ?? ""} onChange={(e) => set(i, { cap_min: Number(e.target.value) || null })} aria-label={`Part ${i + 1} minutes`} /></Field>
              )}
              <div className="flex gap-1 ml-auto">
                <Button type="button" size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></Button>
                <Button type="button" size="sm" variant="ghost" aria-label="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></Button>
                <Button type="button" size="sm" variant="ghost" aria-label="Duplicate part" onClick={() => insert([clone(s)], i + 1)}><CopyPlus size={16} /></Button>
                <Button type="button" size="sm" variant="ghost" aria-label="Save part as a template" onClick={() => { setNaming({ kind: "section", index: i }); setTplName(s.title); }}><BookmarkPlus size={16} /></Button>
                <Button type="button" size="sm" variant="ghost" aria-label="Remove part" onClick={() => remove(i)}><Trash2 size={16} /></Button>
              </div>
            </div>
            {naming?.kind === "section" && naming.index === i && nameBox}

            <div className={lv ? (s.stack ? "grid gap-3" : "grid gap-2 md:grid-cols-3") : ""} data-editor-levels={lv ? (s.stack ? "stacked" : "side") : undefined}>
              <div>
                {lv && <div className="text-xs font-bold text-muted mb-1">{names.rx}</div>}
                <Textarea rows={lv && s.stack ? 6 : 4} value={s.body} onChange={(e) => set(i, { body: e.target.value })} placeholder={s.kind === "wod" ? "21-15-9\nThrusters 95/65\nPull-ups" : "What to do"} aria-label={`Part ${i + 1} workout`} className="py-2" />
              </div>
              {lv && (["scaled", "foundations"] as const).map((k) => (
                <div key={k}>
                  <div className="text-xs font-bold text-muted mb-1">{k === "scaled" ? names.scaled : names.foundations}</div>
                  <Textarea rows={s.stack ? 6 : 4} value={s.levels?.[k] ?? ""} onChange={(e) => set(i, { levels: { ...(s.levels ?? {}), [k]: e.target.value } })} aria-label={`Part ${i + 1} ${k}`} className="py-2"
                    placeholder={k === "scaled" ? "21-15-9\nThrusters 65/45\nBanded pull-ups" : "15-12-9\nPVC thrusters\nRing rows"} />
                </div>
              ))}
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Score">
                <Select value={s.score} onChange={(e) => set(i, { score: e.target.value as ScoreType })} aria-label={`Part ${i + 1} score`}>{SCORE_TYPES.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select>
              </Field>
              {s.score === "load" && (
                <>
                  <Field label="Lift (for PRs)">
                    <Select value={s.lift ?? ""} onChange={(e) => set(i, { lift: e.target.value || null })} aria-label={`Part ${i + 1} lift`}><option value="">None</option>{LIFTS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select>
                  </Field>
                  <Field label="Reps (1 = 1RM)"><Input inputMode="numeric" value={s.reps ?? ""} onChange={(e) => set(i, { reps: Number(e.target.value) || null })} placeholder="1" aria-label={`Part ${i + 1} reps`} /></Field>
                </>
              )}
              {!minutes && (s.score === "time" || s.score === "rounds_reps" || s.score === "reps") && (
                <Field label="Time cap (min)"><Input inputMode="numeric" value={s.cap_min ?? ""} onChange={(e) => set(i, { cap_min: Number(e.target.value) || null })} aria-label={`Part ${i + 1} minutes`} /></Field>
              )}
            </div>

            {/* What the member's score box will look like */}
            <div className="rounded-xl bg-bg px-3 py-2 text-sm flex flex-wrap items-center gap-2" data-testid={`score-preview-${i}`}>
              <span className="text-muted">Members log:</span>
              {s.score === "none" ? <span>nothing (not scored)</span> : (
                <>
                  <span className="font-medium">{scoreHint(s)}</span>
                  <span className="text-muted">as</span>
                  {levelOptions(names).map((d) => <Badge key={d.key}>{d.label}</Badge>)}
                  {f.key && s.cap_min ? <span className="text-muted">· {f.key === "for_time" || f.key === "max_reps" ? `${s.cap_min} min cap` : `${s.cap_min} min`}</span> : null}
                </>
              )}
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <label className="inline-flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={lv}
                onChange={(e) => { const on = e.target.checked; setLevelsOpen((l) => { const c = [...l]; c[i] = on; return c; }); }} aria-label={`Part ${i + 1} levels`} />Separate {names.scaled} / {names.foundations} versions</label>
              {lv && <label className="inline-flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={!s.stack}
                onChange={(e) => set(i, { stack: e.target.checked ? null : true })} aria-label={`Part ${i + 1} side by side`} />Side by side (untick to stack them, each full width)</label>}
              <label className="inline-flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={s.tv !== false}
                onChange={(e) => set(i, { tv: e.target.checked ? null : false })} /><Tv size={14} />Show on the TV</label>
            </div>
            {!lv && hasLevels(s) && <p className="text-sm text-muted" data-testid={`levels-hidden-${i}`}>{names.scaled} and {names.foundations} versions are hidden and will be removed when you save. Tick &quot;Separate versions&quot; to bring them back.</p>}
            {!lv && <Field label="Scaling notes (optional)"><Textarea rows={2} value={s.scaling ?? ""} onChange={(e) => set(i, { scaling: e.target.value })} placeholder={`${names.scaled}: 65/45, banded pull-ups`} className="py-2" /></Field>}
          </div>
        );
      })}

      {/* Add parts with one tap */}
      <div className="rounded-2xl border border-dashed border-line p-3 space-y-2" data-testid="add-parts">
        <div className="text-sm font-medium">Add a part</div>
        <div className="flex flex-wrap gap-2">
          {SECTION_KINDS.map((k) => (
            <Button key={k.key} type="button" size="sm" variant="outline" onClick={() => insert([emptySection(k.key)])}><Plus size={14} />{k.label}</Button>
          ))}
        </div>
        {partTemplates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-sm text-muted">Saved parts:</span>
            {partTemplates.map((t) => (
              <span key={t.id} className="inline-flex items-center rounded-full border border-line bg-surface">
                <button type="button" className="h-8 pl-3 pr-2 text-sm font-medium hover:underline" onClick={() => insert(t.data.sections.map(clone))}>+ {t.name}</button>
                <button type="button" className="h-8 pr-2 text-muted hover:text-ink" aria-label={`Delete template ${t.name}`}
                  onClick={() => start(async () => { const r = await deleteTemplate(t.id); setState(r); if (r.ok) setTemplates((x) => x.filter((y) => y.id !== t.id)); })}><X size={14} /></button>
              </span>
            ))}
          </div>
        )}
      </div>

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
