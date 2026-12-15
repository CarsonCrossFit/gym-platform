"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea, Badge } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { ask } from "@/components/confirm";
import { Sheet } from "@/components/sheet";
import {
  SECTION_KINDS, SCORE_TYPES, LIFTS, FORMATS, DEFAULT_LEVELS, activeLevels, levelColumns, levelName, mainKey, type Level, emptySection, formatOf, minutesLabel, scoreHint, hasLevels, liftLabel,
  type Section, type SectionKind, type ScoreType, type Format,
} from "@/lib/workouts";
import { guessPart, splitWorkout, movesIn, modalities, BENCHMARKS, WATCH_MOVES, type Guess } from "@/lib/workout-smart";
import { saveWorkout, deleteWorkout, copyWorkout, saveTemplate, deleteTemplate, loadWorkoutFrom, type Template } from "@/lib/workout-actions";
import { WorkoutView } from "./workout-view";
import { cn } from "@/lib/utils";
import {
  ArrowDown, ArrowUp, Plus, Trash2, Loader2, Copy, CopyPlus, BookmarkPlus, FolderOpen, Tv, X, ClipboardPaste, Medal, Sparkles, History, Smartphone, CalendarSearch, Wand2,
} from "lucide-react";

export type EditorWorkout = {
  id: string | null; program_key: string; day: string; title: string; sections: Section[]; benchmark: string; notes: string;
  is_published: boolean; visible_from: string | null;
};
/** Other days of this program (about 8 weeks back, 2 ahead) for the "last programmed" hints and the week strip. */
export type EditorHistory = { day: string; parts: { kind: string; moves: string[]; mods: string[]; lift: string | null }[] }[];

type Naming = { kind: "section"; index: number } | { kind: "workout" } | null;
/** Fields the coach changed by hand in this part (smart typing leaves those alone). */
type Touched = { format?: boolean; score?: boolean; lift?: boolean; cap?: boolean };

const DAY = 86400000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const short = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const moveLabel = (k: string) => WATCH_MOVES.find((m) => m.key === k)?.label ?? liftLabel(k);
const kindLabel = (k: string) => SECTION_KINDS.find((x) => x.key === k)?.label ?? "Part";
const MAIN_KINDS = ["strength", "wod", "interval"];

/** Applies a guess to a part, field by field, skipping what the coach set by hand. */
function applyGuess(s: Section, g: Guess, t: Touched): Section {
  const out = { ...s };
  if (!t.format) out.format = (g.format || null) as Format | null;
  if (!t.cap) out.cap_min = g.cap_min;
  if (!t.score) out.score = g.score as ScoreType;
  if (!t.lift) { out.lift = g.score === "load" ? g.lift : null; out.reps = g.score === "load" && g.lift ? g.reps : null; }
  return out;
}
const sameAsGuess = (s: Section, g: Guess) => (s.format ?? "") === g.format && (s.score === g.score) && ((s.cap_min ?? null) === (g.cap_min ?? null)) && ((s.lift ?? null) === (g.score === "load" ? g.lift : null));
const guessText = (g: Guess) => [formatOf(g.format).key ? formatOf(g.format).label : null, g.cap_min ? `${g.cap_min} min` : null, g.lift ? `${liftLabel(g.lift)}${g.reps && g.reps > 1 ? ` ${g.reps}RM` : " 1RM"}` : null, `scored ${SCORE_TYPES.find((x) => x.key === g.score)?.label.toLowerCase().replace(/ \(.*\)/, "")}`].filter(Boolean).join(" · ");

/** Grows a textarea with its text, so the whole part is visible while typing. */
function AutoText(props: React.ComponentProps<typeof Textarea>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(520, el.scrollHeight + 2)}px`; }, [props.value]);
  return <Textarea ref={ref} {...props} />;
}

/** A small pill-shaped native select: one tap, phone-friendly, no custom popups. */
function Pill({ label, value, onChange, children, className, auto }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode; className?: string; auto?: boolean }) {
  return (
    <span className={cn("relative inline-flex items-center", className)}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
        className={cn("h-9 min-h-9 appearance-none rounded-full border pl-3 pr-7 text-sm font-medium bg-surface cursor-pointer", auto ? "border-brand/40 bg-brand/5" : "border-line")}>
        {children}
      </select>
      <span className="pointer-events-none absolute right-2.5 text-muted text-xs" aria-hidden>▾</span>
    </span>
  );
}

/**
 * The workout editor. Coaches write each part the way they'd write the whiteboard; the editor reads it and fills in
 * the format, minutes, scoring and PR lift (shown as chips they can change). Paste a whole workout, insert a benchmark,
 * copy any day, see the member's phone view live, and see when each movement was last programmed.
 */
export function WorkoutEditor({ w, back, releaseHour, nextDay, templates: initialTemplates = [], names = DEFAULT_LEVELS, history = [], programs = [] }: {
  names?: Level[];
  w: EditorWorkout; back: string; releaseHour: number; nextDay: string; templates?: Template[];
  history?: EditorHistory; programs?: { key: string; name: string }[];
}) {
  const router = useRouter();
  const isNew = !w.sections.length;
  const [title, setTitle] = useState(w.title);
  const [sections, setSections] = useState<Section[]>(isNew ? [emptySection("warmup"), emptySection("strength"), emptySection("wod")] : w.sections);
  // parts loaded from a saved workout keep their settings; new parts follow what's typed
  const [touched, setTouched] = useState<Touched[]>(() => (isNew ? [{}, {}, {}] : w.sections.map(() => ({ format: true, score: true, lift: true, cap: true }))));
  const [benchmark, setBenchmark] = useState(w.benchmark);
  const [notes, setNotes] = useState(w.notes);
  const [published, setPublished] = useState(w.is_published);
  const [release, setRelease] = useState<"evening" | "now" | "custom">(w.visible_from ? "custom" : "evening");
  const [releaseAt, setReleaseAt] = useState(w.visible_from ? w.visible_from.slice(0, 16) : "");
  const [templates, setTemplates] = useState<Template[]>(initialTemplates);
  const [levelsOpen, setLevelsOpen] = useState<boolean[]>(() => (w.sections.length ? w.sections : []).map(hasLevels));
  // the gym's levels (Settings > Workout levels); one level means no separate versions
  const offered = activeLevels(names);
  const topKey = offered[0]?.key ?? "rx";
  const [naming, setNaming] = useState<Naming>(null);
  const [tplName, setTplName] = useState("");
  const [showTemplates, setShowTemplates] = useState(false);
  const [sheet, setSheet] = useState<null | "paste" | "bench" | "copy">(null);
  const [pasteText, setPasteText] = useState("");
  const [copyDay, setCopyDay] = useState("");
  const [copyProgram, setCopyProgram] = useState(w.program_key);
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<{ at: number; data: Snapshot } | null>(null);
  const [dirty, setDirty] = useState(false);

  // ---------- parts ----------
  const set = (i: number, patch: Partial<Section>, touch?: keyof Touched) => {
    setDirty(true);
    setSections((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    if (touch) setTouched((t) => t.map((x, j) => (j === i ? { ...x, [touch]: true } : x)));
  };
  const setBody = (i: number, body: string) => {
    setDirty(true);
    setSections((all) => all.map((x, j) => (j === i ? applyGuess({ ...x, body }, guessPart(body, x.kind), touched[i] ?? {}) : x)));
  };
  const setKind = (i: number, kind: SectionKind) => {
    setDirty(true);
    setSections((all) => all.map((x, j) => (j === i ? applyGuess({ ...x, kind }, guessPart(x.body, kind), touched[i] ?? {}) : x)));
  };
  const move = (i: number, d: number) => {
    const swap = <T,>(a: T[]) => { const c = [...a]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x); return c; };
    setSections(swap); setLevelsOpen(swap); setTouched(swap); setDirty(true);
  };
  const insert = (parts: Section[], at = sections.length, manual = true) => {
    setSections((s) => [...s.slice(0, at), ...parts, ...s.slice(at)]);
    setLevelsOpen((l) => [...l.slice(0, at), ...parts.map(hasLevels), ...l.slice(at)]);
    setTouched((t) => [...t.slice(0, at), ...parts.map(() => (manual ? { format: true, score: true, lift: true, cap: true } : {})), ...t.slice(at)]);
    setDirty(true);
  };
  const replaceAll = (parts: Section[], manual = true) => {
    setSections(parts); setLevelsOpen(parts.map(hasLevels)); setTouched(parts.map(() => (manual ? { format: true, score: true, lift: true, cap: true } : {}))); setDirty(true);
  };
  const remove = (i: number) => { setSections((x) => x.filter((_, j) => j !== i)); setLevelsOpen((x) => x.filter((_, j) => j !== i)); setTouched((x) => x.filter((_, j) => j !== i)); setDirty(true); };
  const setFormat = (i: number, f: Format) => {
    const def = formatOf(f).score;
    set(i, { format: f || null, ...(def ? { score: def as ScoreType } : {}) }, "format");
    if (def) setTouched((t) => t.map((x, j) => (j === i ? { ...x, score: true } : x)));
  };
  const empty = (s: Section) => !s.body.trim() && !s.title.trim();
  const hour = releaseHour > 12 ? `${releaseHour - 12} PM` : releaseHour === 12 ? "noon" : `${releaseHour} AM`;
  const partTemplates = templates.filter((t) => t.kind === "section");
  const dayTemplates = templates.filter((t) => t.kind === "workout");
  const clone = (s: Section): Section => JSON.parse(JSON.stringify(s));

  // ---------- autosave (this device) ----------
  type Snapshot = { title: string; sections: Section[]; benchmark: string; notes: string };
  const key = `gymos-wod-draft:${w.program_key}:${w.day}`;
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const d = JSON.parse(raw) as { at: number; data: Snapshot };
      const same = JSON.stringify(d.data.sections) === JSON.stringify(w.sections) && d.data.title === w.title && d.data.notes === w.notes;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this device's saved draft once after mount
      if (!same && d.data.sections.some((s) => s.body.trim())) setDraft(d); else localStorage.removeItem(key);
    } catch { /* old or broken draft: ignore */ }
  }, [key, w.sections, w.title, w.notes]);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => { try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data: { title, sections, benchmark, notes } })); } catch { /* storage full */ } }, 600);
    return () => clearTimeout(t);
  }, [dirty, key, title, sections, benchmark, notes]);

  // Unticking "side by side" only hides the other levels; they are dropped when you save (after a check), so ticking it again brings them back.
  const finalSections = useCallback(() => sections.map((s, i) => (levelsOpen[i] ? s : { ...s, levels: null, stack: null })), [sections, levelsOpen]);
  const hiddenLevels = sections.filter((s, i) => !levelsOpen[i] && hasLevels(s)).length;
  const save = useCallback(async () => {
    if (hiddenLevels) {
      const ok = await ask({
        title: "Remove the other level versions?",
        body: `${hiddenLevels === 1 ? "One part has" : `${hiddenLevels} parts have`} its level versions turned off, so saving removes that text. Tick the level chip again to keep it.`,
        confirm: "Remove and save", cancel: "Keep them", danger: true,
      });
      if (!ok) { setLevelsOpen(sections.map((s, i) => levelsOpen[i] || hasLevels(s))); return; }
    }
    start(async () => {
      const r = await saveWorkout({ id: w.id, program_key: w.program_key, day: w.day, title, sections: finalSections(), benchmark, notes, is_published: published, release, release_at: releaseAt });
      setState(r);
      if (r.ok) { try { localStorage.removeItem(key); } catch { /* */ } setDirty(false); router.push(back); }
    });
  }, [hiddenLevels, sections, levelsOpen, w, title, finalSections, benchmark, notes, published, release, releaseAt, key, router, back]);

  // Ctrl/Cmd + S (or Enter) saves from anywhere in the editor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "s" || e.key === "Enter")) { e.preventDefault(); if (!pending) save(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, pending]);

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
    replaceAll(t.data.sections.map(clone));
    if (t.data.title) setTitle(t.data.title);
    if (t.data.benchmark) setBenchmark(t.data.benchmark);
    if (t.data.notes) setNotes(t.data.notes);
    setShowTemplates(false);
    setState({ ok: `Loaded “${t.name}”. Change anything, then save.` });
  };

  // ---------- paste / benchmarks / copy ----------
  const pasted = useMemo(() => splitWorkout(pasteText), [pasteText]);
  const applyPaste = (mode: "replace" | "add") => {
    const parts: Section[] = pasted.map((p) => ({ ...emptySection(p.kind as SectionKind), body: p.body, title: p.title, format: (p.format || null) as Format | null, cap_min: p.cap_min, score: p.score as ScoreType, lift: p.score === "load" ? p.lift : null, reps: p.score === "load" && p.lift ? p.reps : null }));
    if (mode === "replace" || sections.every(empty)) replaceAll(parts, false); else insert(parts, sections.length, false);
    setSheet(null); setPasteText("");
    setState({ ok: `Added ${parts.length} part${parts.length === 1 ? "" : "s"} from your paste. Check the chips under each one.` });
  };
  const pickBenchmark = (b: (typeof BENCHMARKS)[number]) => {
    const part: Section = { ...emptySection("wod"), title: b.name, body: b.body, format: b.format as Format, score: b.score as ScoreType, cap_min: b.cap_min ?? null };
    // replace an empty WOD part if there is one, else add
    const at = sections.findIndex((s) => s.kind === "wod" && !s.body.trim());
    if (at >= 0) { setSections((s) => s.map((x, j) => (j === at ? part : x))); setTouched((t) => t.map((x, j) => (j === at ? { format: true, score: true, lift: true, cap: true } : x))); setDirty(true); }
    else insert([part]);
    setBenchmark(b.name);
    setSheet(null);
    setState({ ok: `${b.name} added. Scores will be compared with past ${b.name} results.` });
  };
  const copyFrom = () => start(async () => {
    const r = await loadWorkoutFrom(copyDay, copyProgram);
    if (!r.w) { setState(r); return; }
    replaceAll(r.w.sections.map(clone));
    setTitle(r.w.title); setBenchmark(r.w.benchmark); if (r.w.notes) setNotes(r.w.notes);
    setSheet(null);
    setState({ ok: `Copied ${short(copyDay)}. Change anything, then save.` });
  });

  // ---------- last programmed + week balance ----------
  const lastFor = (key: string) => {
    let best: { day: string; kind: string } | null = null, next: { day: string; kind: string } | null = null;
    for (const h of history) {
      for (const p of h.parts) {
        if (!p.moves.includes(key) || !MAIN_KINDS.includes(p.kind)) continue;
        if (h.day < w.day && (!best || h.day > best.day)) best = { day: h.day, kind: p.kind };
        if (h.day > w.day && (!next || h.day < next.day)) next = { day: h.day, kind: p.kind };
      }
    }
    return { best, next };
  };
  const weekStartOf = (d: string) => { const x = new Date(d + "T12:00:00"); const k = (x.getDay() + 6) % 7; return new Date(x.getTime() - k * DAY).toISOString().slice(0, 10); };
  const week = useMemo(() => {
    const ws = weekStartOf(w.day);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.parse(ws + "T12:00:00") + i * DAY).toISOString().slice(0, 10);
      const parts = d === w.day
        ? sections.filter((s) => MAIN_KINDS.includes(s.kind)).map((s) => ({ kind: s.kind, moves: movesIn(s.body), mods: modalities(s.body), lift: s.lift ?? null }))
        : (history.find((h) => h.day === d)?.parts ?? []).filter((p) => MAIN_KINDS.includes(p.kind));
      const mods = [...new Set(parts.flatMap((p) => p.mods))];
      const lifts = [...new Set(parts.flatMap((p) => p.moves.filter((m) => LIFTS.some((l) => l.key === m))))];
      return { d, mods, lifts, has: parts.length > 0, me: d === w.day };
    });
  }, [history, sections, w.day]);
  const liftCount = new Map<string, number>();
  for (const x of week) for (const l of x.lifts) liftCount.set(l, (liftCount.get(l) ?? 0) + 1);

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

  const phone = (
    <div className="rounded-[28px] border-[6px] border-ink/90 bg-bg p-3 shadow-sm" data-testid="editor-preview">
      <p className="mb-2 text-center text-[11px] font-semibold text-muted">What members see</p>
      {title && <p className="mb-2 font-bold">{title}{benchmark ? <Badge tone="violet" className="ml-2">{benchmark}</Badge> : null}</p>}
      <WorkoutView sections={finalSections().filter((s) => !empty(s))} names={names} className="space-y-2 text-sm" cardClassName="p-3" />
      {sections.every(empty) && <p className="py-8 text-center text-sm text-muted">Start typing a part and it shows up here.</p>}
    </div>
  );

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4 min-w-0">
        {draft && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm" data-testid="draft-restore">
            <span className="flex-1">You have unsaved changes from {new Date(draft.at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })} on this device.</span>
            <Button size="sm" onClick={() => { replaceAll(draft.data.sections, true); setTitle(draft.data.title); setBenchmark(draft.data.benchmark); setNotes(draft.data.notes); setDraft(null); }}>Restore</Button>
            <Button size="sm" variant="ghost" onClick={() => { try { localStorage.removeItem(key); } catch { /* */ } setDraft(null); }}>Discard</Button>
          </div>
        )}

        {/* The week at a glance: what each day hits, so lifts and modalities don't pile up */}
        <div className="rounded-2xl border border-line bg-surface p-3" data-testid="week-balance">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-muted"><Sparkles size={14} aria-hidden />This week&apos;s balance <span className="font-normal">W weightlifting · G gymnastics · M cardio</span></div>
          <div className="grid grid-cols-7 gap-1">
            {week.map((x) => (
              <div key={x.d} data-week-day={x.d} className={cn("rounded-lg px-1 py-1.5 text-center", x.me ? "bg-ink text-white" : "bg-bg")}>
                <div className="text-[11px] font-semibold">{new Date(x.d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })}</div>
                <div className="mt-0.5 flex justify-center gap-0.5 text-[10px] font-bold">
                  {x.has ? (["W", "G", "M"] as const).map((m) => <span key={m} className={cn(x.mods.includes(m) ? "" : "opacity-25")}>{m}</span>) : <span className="opacity-50">–</span>}
                </div>
                {x.lifts.length > 0 && <div className={cn("mt-0.5 truncate text-[10px] leading-tight", x.me ? "text-white/80" : "text-muted")} title={x.lifts.map(liftLabel).join(", ")}>{x.lifts.map(liftLabel).join(", ")}</div>}
              </div>
            ))}
          </div>
          {[...liftCount].filter(([, n]) => n > 1).map(([l, n]) => (
            <p key={l} className="mt-2 text-xs text-amber-800" data-lift-repeat={l}>{liftLabel(l)} shows up {n} times this week.</p>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name (optional)"><Input value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} placeholder="Heavy day" /></Field>
          <Field label="Benchmark or Hero name" hint="Only for repeat tests like Fran, Murph or the Foundations 7-min. Scores get compared over time.">
            <Input value={benchmark} onChange={(e) => { setBenchmark(e.target.value); setDirty(true); }} placeholder="Fran" list="benchmarks" />
            <datalist id="benchmarks">{BENCHMARKS.map((b) => <option key={b.name} value={b.name} />)}</datalist>
          </Field>
        </div>

        {/* Quick tools */}
        <div className="flex flex-wrap items-center gap-2" data-testid="editor-tools">
          <Button type="button" size="sm" variant="outline" onClick={() => setSheet("paste")} data-testid="paste-open"><ClipboardPaste size={16} />Paste a workout</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setSheet("bench")} data-testid="bench-open"><Medal size={16} />Benchmarks</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setSheet("copy")} data-testid="copy-open"><CalendarSearch size={16} />Copy from a day</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setShowTemplates((v) => !v)} data-testid="templates-open"><FolderOpen size={16} />Templates{dayTemplates.length ? ` (${dayTemplates.length})` : ""}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setNaming({ kind: "workout" }); setTplName(title); }}><BookmarkPlus size={16} />Save as template</Button>
          <Button type="button" size="sm" variant="ghost" className="xl:hidden" onClick={() => setPreview(true)} data-testid="preview-open"><Smartphone size={16} />Preview</Button>
        </div>
        {naming?.kind === "workout" && nameBox}
        {showTemplates && (
          <div className="rounded-2xl border border-line bg-surface p-3 space-y-2" data-testid="templates-list">
            {!dayTemplates.length ? <p className="text-sm text-muted">No saved workouts yet. Build one, then press “Save as template”.</p> : dayTemplates.map((t) => (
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
          // the other levels' boxes for this part, in the gym's order (main version first)
          const others = levelColumns({ ...s, main: s.main || (hasLevels(s) ? undefined : topKey) }, names).filter((c) => !c.main);
          const t = touched[i] ?? {};
          const g = s.body.trim() ? guessPart(s.body, s.kind) : null;
          const auto = !!g && !(t.format && t.score && t.lift && t.cap);
          const suggest = g && t.format && t.score && !sameAsGuess(s, g) && g.why.length > 0 && !g.why[0].includes("no format") ? g : null;
          const moves = MAIN_KINDS.includes(s.kind) ? movesIn(s.body).slice(0, 4) : [];
          return (
            <div key={i} className="rounded-2xl border border-line p-4 space-y-3 bg-surface" data-part={i}>
              <div className="flex flex-wrap items-center gap-2">
                <Pill label={`Part ${i + 1} type`} value={s.kind} onChange={(v) => setKind(i, v as SectionKind)}>{SECTION_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Pill>
                <Input value={s.title} onChange={(e) => set(i, { title: e.target.value })} placeholder={s.kind === "wod" ? "Heading (optional), like Fran" : "Heading (optional)"} aria-label={`Part ${i + 1} heading`}
                  className="h-9 min-h-9 flex-1 min-w-36 border-transparent bg-transparent px-1 font-semibold hover:border-line focus:border-line" />
                <div className="flex gap-0.5 ml-auto">
                  <Button type="button" size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></Button>
                  <Button type="button" size="sm" variant="ghost" aria-label="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></Button>
                  <Button type="button" size="sm" variant="ghost" aria-label="Duplicate part" onClick={() => insert([clone(s)], i + 1)}><CopyPlus size={16} /></Button>
                  <Button type="button" size="sm" variant="ghost" aria-label="Save part as a template" onClick={() => { setNaming({ kind: "section", index: i }); setTplName(s.title); }}><BookmarkPlus size={16} /></Button>
                  <Button type="button" size="sm" variant="ghost" aria-label="Remove part" onClick={() => remove(i)}><Trash2 size={16} /></Button>
                </div>
              </div>
              {naming?.kind === "section" && naming.index === i && nameBox}

              <div className={lv ? (s.stack ? "grid gap-3" : cn("grid gap-2", EDIT_COLS[Math.min(6, others.length + 1)])) : ""} data-editor-levels={lv ? (s.stack ? "stacked" : "side") : undefined}>
                <div>
                  {lv && <div className="text-xs font-bold text-muted mb-1">{levelName(names, mainKey(s))}</div>}
                  <AutoText rows={3} value={s.body} onChange={(e) => setBody(i, e.target.value)} aria-label={`Part ${i + 1} workout`} className="py-2 font-[450] leading-relaxed"
                    placeholder={s.kind === "wod" ? "Write it like the whiteboard:\nAMRAP 12\n10 wall balls\n10 box jumps" : s.kind === "strength" ? "Back squat\nBuild to a heavy 5" : "What to do"} />
                </div>
                {lv && others.map((c, n) => (
                  <div key={c.key} data-editor-level={c.key}>
                    <div className="text-xs font-bold text-muted mb-1">{c.name}</div>
                    <AutoText rows={3} value={s.levels?.[c.key] ?? ""} onChange={(e) => set(i, { levels: { ...(s.levels ?? {}), [c.key]: e.target.value } })} aria-label={`Part ${i + 1} ${c.name} version`} className="py-2"
                      placeholder={n === 0 ? "21-15-9\nThrusters 65/45\nBanded pull-ups" : "15-12-9\nPVC thrusters\nRing rows"} />
                  </div>
                ))}
              </div>

              {/* Settings as chips: filled in from what was typed (highlighted), one tap to change */}
              <div className="flex flex-wrap items-center gap-1.5" data-part-chips>
                {auto && <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-strong" title="Filled in from what you typed. Change any chip and it stays."><Wand2 size={13} aria-hidden />Auto</span>}
                <Pill label={`Part ${i + 1} format`} value={s.format ?? ""} onChange={(v) => setFormat(i, v as Format)} auto={auto && !t.format}>{FORMATS.map((k) => <option key={k.key} value={k.key}>{k.key ? k.label : "No format"}</option>)}</Pill>
                {minutes && (
                  <span className={cn("inline-flex h-9 items-center gap-1 rounded-full border pl-3 pr-2 text-sm", auto && !t.cap ? "border-brand/40 bg-brand/5" : "border-line")}>
                    <input inputMode="numeric" value={s.cap_min ?? ""} onChange={(e) => set(i, { cap_min: Number(e.target.value.replace(/\D/g, "")) || null }, "cap")} aria-label={`Part ${i + 1} minutes`} placeholder="–" className="w-8 bg-transparent text-right font-medium outline-none" />
                    <span className="text-muted">{f.key === "for_time" || f.key === "max_reps" ? "min cap" : "min"}</span>
                  </span>
                )}
                <Pill label={`Part ${i + 1} score`} value={s.score} onChange={(v) => set(i, { score: v as ScoreType }, "score")} auto={auto && !t.score}>{SCORE_TYPES.map((k) => <option key={k.key} value={k.key}>{k.key === "none" ? "Not scored" : `Score: ${k.label.replace(/ \(.*\)/, "")}`}</option>)}</Pill>
                {s.score === "load" && (
                  <>
                    <Pill label={`Part ${i + 1} lift`} value={s.lift ?? ""} onChange={(v) => set(i, { lift: v || null, reps: v ? (s.reps ?? 1) : null }, "lift")} auto={auto && !t.lift && !!s.lift}><option value="">No PR lift</option>{LIFTS.map((l) => <option key={l.key} value={l.key}>PR: {l.label}</option>)}</Pill>
                    {s.lift && (
                      <span className="inline-flex h-9 items-center gap-1 rounded-full border border-line pl-3 pr-2 text-sm">
                        <input inputMode="numeric" value={s.reps ?? ""} onChange={(e) => set(i, { reps: Number(e.target.value.replace(/\D/g, "")) || null }, "lift")} placeholder="1" aria-label={`Part ${i + 1} reps`} className="w-6 bg-transparent text-right font-medium outline-none" />
                        <span className="text-muted">RM</span>
                      </span>
                    )}
                  </>
                )}
                {!minutes && (s.score === "time" || s.score === "rounds_reps" || s.score === "reps") && (
                  <span className="inline-flex h-9 items-center gap-1 rounded-full border border-line pl-3 pr-2 text-sm">
                    <input inputMode="numeric" value={s.cap_min ?? ""} onChange={(e) => set(i, { cap_min: Number(e.target.value.replace(/\D/g, "")) || null }, "cap")} aria-label={`Part ${i + 1} minutes`} placeholder="–" className="w-8 bg-transparent text-right font-medium outline-none" />
                    <span className="text-muted">min cap</span>
                  </span>
                )}
                {(others.length > 0 || lv) && (
                  <label className={cn("inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm", lv ? "border-ink bg-ink text-white" : "border-line")}>
                    <input type="checkbox" className="h-4 w-4 accent-current" checked={lv} onChange={(e) => {
                      const on = e.target.checked;
                      // a part's main version is written for the gym's top level at the time
                      if (on && !s.main && !hasLevels(s)) set(i, { main: topKey });
                      setLevelsOpen((l) => { const c = [...l]; c[i] = on; return c; });
                    }} aria-label={`Part ${i + 1} levels`} />
                    {others.map((c) => c.name).join(" / ") || "Levels"}
                  </label>
                )}
                <label className={cn("inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm", s.tv !== false ? "border-line" : "border-line text-muted line-through")}>
                  <input type="checkbox" className="h-4 w-4 accent-current" checked={s.tv !== false} onChange={(e) => set(i, { tv: e.target.checked ? null : false })} aria-label={`Part ${i + 1} on TV`} /><Tv size={14} aria-hidden />TV
                </label>
              </div>
              {lv && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={!s.stack}
                onChange={(e) => set(i, { stack: e.target.checked ? null : true })} aria-label={`Part ${i + 1} side by side`} />Side by side (untick to stack them, each full width)</label>}

              {suggest && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-brand/5 px-3 py-1.5 text-sm" data-suggest={i}>
                  <Wand2 size={14} className="text-brand-strong" aria-hidden /><span>Looks like: <b>{guessText(suggest)}</b></span>
                  <button type="button" className="ml-auto font-semibold text-brand-strong hover:underline" onClick={() => { setSections((all) => all.map((x, j) => (j === i ? applyGuess(x, suggest, {}) : x))); setTouched((tt) => tt.map((x, j) => (j === i ? {} : x))); setDirty(true); }}>Use this</button>
                </div>
              )}

              {/* When was this last programmed? */}
              {moves.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" data-last-done={i}>
                  <History size={13} className="mt-0.5" aria-hidden />
                  {moves.map((m) => {
                    const { best, next } = lastFor(m);
                    const ago = best ? daysBetween(best.day, w.day) : null;
                    return (
                      <span key={m} data-move={m} className={cn(ago !== null && ago <= 3 && "font-semibold text-amber-800")}>
                        {moveLabel(m)}: {best ? `${ago === 1 ? "yesterday" : `${ago} days ago`} (${short(best.day)}, ${kindLabel(best.kind)})` : "not in the last 8 weeks"}
                        {next ? ` · again ${short(next.day)}` : ""}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* What the member's score box will look like */}
              <div className="rounded-xl bg-bg px-3 py-2 text-sm flex flex-wrap items-center gap-2" data-testid={`score-preview-${i}`}>
                <span className="text-muted">Members log:</span>
                {s.score === "none" ? <span>nothing (not scored)</span> : (
                  <>
                    <span className="font-medium">{s.score === "rounds_reps" ? "Rounds + reps (two boxes)" : s.score === "time" ? `${scoreHint(s)}, or rounds + reps if capped` : scoreHint(s)}</span>
                    {s.score !== "load" && offered.length > 1 && <><span className="text-muted">as</span>{offered.map((d) => <Badge key={d.key}>{d.name}</Badge>)}</>}
                    {f.key && s.cap_min ? <span className="text-muted">· {f.key === "for_time" || f.key === "max_reps" ? `${s.cap_min} min cap` : `${s.cap_min} min`}</span> : null}
                  </>
                )}
              </div>

              {!lv && hasLevels(s) && <p className="text-sm text-muted" data-testid={`levels-hidden-${i}`}>The {others.map((c) => c.name).join(" and ")} versions are hidden and will be removed when you save. Tick &quot;{others.map((c) => c.name).join(" / ")}&quot; to bring them back.</p>}
              {!lv && (
                <details className="text-sm" open={!!s.scaling}>
                  <summary className="cursor-pointer text-muted">Scaling notes</summary>
                  <Textarea rows={2} value={s.scaling ?? ""} onChange={(e) => set(i, { scaling: e.target.value })} placeholder={`${offered[1]?.name ?? "Scaled"}: 65/45, banded pull-ups`} className="mt-1 py-2" aria-label={`Part ${i + 1} scaling`} />
                </details>
              )}
            </div>
          );
        })}

        {/* Add parts with one tap */}
        <div className="rounded-2xl border border-dashed border-line p-3 space-y-2" data-testid="add-parts">
          <div className="text-sm font-medium">Add a part</div>
          <div className="flex flex-wrap gap-2">
            {SECTION_KINDS.map((k) => (
              <Button key={k.key} type="button" size="sm" variant="outline" onClick={() => insert([emptySection(k.key)], sections.length, false)}><Plus size={14} />{k.label}</Button>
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

        <Field label="Coach notes" hint="Only coaches and staff see these: timing, cues, setup."><AutoText rows={3} value={notes} onChange={(e) => { setNotes(e.target.value); setDirty(true); }} className="py-2" /></Field>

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
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
          <Button onClick={save} disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Save workout</Button>
          <span className="hidden text-xs text-muted sm:inline">Ctrl/⌘ + S</span>
          {w.id && <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await copyWorkout(w.id!, nextDay); setState(r.ok ? { ok: `Copied to the next day.` } : r); })}><Copy size={16} />Copy to next day</Button>}
          {w.id && <Button variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await deleteWorkout(w.id!); if (r.ok) { try { localStorage.removeItem(key); } catch { /* */ } router.push(back); } else setState(r); })}><Trash2 size={16} />Delete</Button>}
        </div>
      </div>

      <aside className="hidden xl:block sticky top-4">{phone}</aside>

      <Sheet open={preview} onClose={() => setPreview(false)} title="What members see">{phone}</Sheet>

      <Sheet open={sheet === "paste"} onClose={() => setSheet(null)} title="Paste a workout">
        <p className="mb-2 text-sm text-muted">Paste from Notes, a PDF, an email or a text. Headings like Warm-up, Strength, Metcon, Cool-down (or A), B), C)) split it into parts, and each part&apos;s format and scoring are filled in.</p>
        <Textarea rows={8} value={pasteText} onChange={(e) => setPasteText(e.target.value)} aria-label="Pasted workout" data-testid="paste-text" className="py-2"
          placeholder={"Warm-up\n400 m run\n\nStrength\nBack squat: build to a heavy 5\n\nMetcon\nAMRAP 12\n10 wall balls\n10 box jumps"} />
        {pasted.length > 0 && (
          <ul className="mt-3 space-y-1.5" data-testid="paste-parts">
            {pasted.map((p, i) => (
              <li key={i} className="rounded-lg bg-bg px-3 py-2 text-sm">
                <span className="font-semibold">{kindLabel(p.kind)}</span> <span className="text-muted">· {guessText(p)}</span>
                <p className="truncate text-muted">{p.body.split("\n")[0]}</p>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={!pasted.length} onClick={() => applyPaste("replace")} data-testid="paste-replace">Use these {pasted.length || ""} parts</Button>
          {!sections.every(empty) && <Button variant="outline" disabled={!pasted.length} onClick={() => applyPaste("add")}>Add below what&apos;s there</Button>}
        </div>
      </Sheet>

      <Sheet open={sheet === "bench"} onClose={() => setSheet(null)} title="Benchmarks">
        <p className="mb-3 text-sm text-muted">One tap adds it with the right scoring and names the benchmark, so members see their past results to beat.</p>
        {(["Girls", "Heroes", "Open & other"] as const).map((grp) => (
          <div key={grp} className="mb-3">
            <p className="mb-1 text-xs font-bold text-muted">{grp}</p>
            <div className="grid gap-1.5 sm:grid-cols-2" data-testid="bench-list">
              {BENCHMARKS.filter((b) => b.group === grp).map((b) => (
                <button key={b.name} type="button" onClick={() => pickBenchmark(b)} data-bench={b.name} className="rounded-xl border border-line bg-surface p-2.5 text-left hover:border-brand">
                  <span className="font-semibold">{b.name}</span> <span className="text-xs text-muted">{formatOf(b.format).label}{b.cap_min ? ` · ${b.cap_min} min` : ""}</span>
                  <p className="truncate text-xs text-muted">{b.body.split("\n").slice(0, 3).join(" · ")}</p>
                </button>
              ))}
            </div>
          </div>
        ))}
      </Sheet>

      <Sheet open={sheet === "copy"} onClose={() => setSheet(null)} title="Copy from a day">
        <p className="mb-3 text-sm text-muted">Load any day&apos;s workout into this one, from any class type. Nothing changes on the other day.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Day"><Input type="date" value={copyDay} onChange={(e) => setCopyDay(e.target.value)} aria-label="Day to copy" /></Field>
          {programs.length > 1 && <Field label="Class type"><Select value={copyProgram} onChange={(e) => setCopyProgram(e.target.value)} aria-label="Class type to copy">{programs.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>}
          <Button onClick={copyFrom} disabled={!copyDay || pending} data-testid="copy-go">{pending && <Loader2 size={16} className="animate-spin" />}Load it</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {[7, 14, 28, 364].map((n) => {
            const d = new Date(Date.parse(w.day + "T12:00:00") - n * DAY).toISOString().slice(0, 10);
            return <button key={n} type="button" onClick={() => setCopyDay(d)} className="rounded-full border border-line px-3 py-1.5 hover:bg-bg">{n === 364 ? "Same day last year" : `${n / 7} week${n > 7 ? "s" : ""} ago`} ({short(d)})</button>;
          })}
        </div>
      </Sheet>
    </div>
  );
}

// literal class names so Tailwind keeps them
const EDIT_COLS: Record<number, string> = { 1: "", 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-2 xl:grid-cols-4", 5: "md:grid-cols-3 xl:grid-cols-5", 6: "md:grid-cols-3 xl:grid-cols-6" };
