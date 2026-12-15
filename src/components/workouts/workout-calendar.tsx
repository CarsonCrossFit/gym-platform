"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Badge, Textarea } from "@/components/ui";
import { Sheet } from "@/components/sheet";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { copyText } from "@/lib/copy";
import { addDays, fmtYmd, weekStart } from "@/lib/time";
import { sectionLabel, formatLine, emptySection, DEFAULT_LEVEL_NAMES, type LevelNames, type Section, type SectionKind, type ScoreType, type Format } from "@/lib/workouts";
import { splitWorkout } from "@/lib/workout-smart";
import { splitDays } from "@/lib/workout-days";
import { copyDays, saveTextDays, undoDays, deleteDays, type DaysResult } from "@/lib/workout-actions";
import { PublishWeekButton } from "./import-card";
import { cn } from "@/lib/utils";
import { ClipboardCopy, ClipboardPaste, ClipboardType, Pencil, Eye, Plus, Trash2, CalendarRange, X, Loader2, FileText, MousePointerClick } from "lucide-react";

export type CalWorkout = { day: string; id: string; title: string | null; sections: Section[]; benchmark: string | null; draft: boolean; scores: number };
type Clip = { program: string; programName: string; start: string; days: string[]; text: string };
type Pair = { from: string; to: string };
type Pending =
  | { kind: "text"; anchor: string; text: string }
  | { kind: "copy"; clip: Clip; anchor: string; pairs: Pair[] };

const CLIP_KEY = "gymos-wod-clip";
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const range = (a: string, b: string) => { const [x, y] = a <= b ? [a, b] : [b, a]; return Array.from({ length: between(x, y) + 1 }, (_, i) => addDays(x, i)); };
const norm = (t: string) => t.replace(/\r/g, "").trim();
const editable = (el: EventTarget | null) => !!(el as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable=true], [role=dialog]");

// the copied days live in this browser (so Copy on one screen and Paste on another works), shared across tabs
const listeners = new Set<() => void>();
const clipStore = {
  get: () => (typeof window === "undefined" ? null : window.localStorage.getItem(CLIP_KEY)),
  set: (c: Clip | null) => { if (c) window.localStorage.setItem(CLIP_KEY, JSON.stringify(c)); else window.localStorage.removeItem(CLIP_KEY); listeners.forEach((l) => l()); },
  sub: (l: () => void) => { listeners.add(l); window.addEventListener("storage", l); return () => { listeners.delete(l); window.removeEventListener("storage", l); }; },
};

// a mouse or trackpad (drag and drop on); phones and tablets tap instead
const finePointer = {
  sub: (l: () => void) => { const m = window.matchMedia("(pointer: fine)"); m.addEventListener("change", l); return () => m.removeEventListener("change", l); },
  get: () => window.matchMedia("(pointer: fine)").matches,
};

/** Plain text of some days, for pasting into a message, a newsletter or another app (and back in here). */
export function daysText(list: CalWorkout[], names: LevelNames = DEFAULT_LEVEL_NAMES) {
  return list.map((w) => {
    const head = [fmtYmd(w.day, { weekday: "long", month: "short", day: "numeric" }), w.title].filter(Boolean).join(" - ");
    const parts = w.sections.map((s) => {
      const f = formatLine(s);
      const lv = [s.levels?.scaled ? `${names.scaled}:\n${s.levels.scaled}` : "", s.levels?.foundations ? `${names.foundations}:\n${s.levels.foundations}` : ""].filter(Boolean);
      return [`${sectionLabel(s)}${f ? ` (${f})` : ""}`, lv.length ? `${names.rx}:\n${s.body}` : s.body, ...lv].join("\n");
    });
    return [head, ...parts].join("\n\n");
  }).join("\n\n\n");
}

/** What a day is, in a few words: its title, else the main scored part ("WOD · AMRAP 12: 5 pull-ups…"). */
function headline(w: CalWorkout) {
  if (w.title || w.benchmark) return w.title || w.benchmark;
  const main = [...w.sections].reverse().find((s) => s.kind === "wod") ?? [...w.sections].reverse().find((s) => s.score !== "none") ?? w.sections[0];
  if (!main) return "";
  const f = formatLine(main);
  return `${sectionLabel(main)}${f ? ` · ${f}` : ""}: ${main.body.split("\n").find((l) => l.trim()) ?? ""}`;
}

/** Pasted text for one day -> the parts the editor would make from it. */
function partsOf(text: string): Section[] {
  return splitWorkout(text).map((p) => ({
    ...emptySection(p.kind as SectionKind), body: p.body, title: p.title, format: (p.format || null) as Format | null, cap_min: p.cap_min,
    score: p.score as ScoreType, lift: p.score === "load" ? p.lift : null, reps: p.score === "load" && p.lift ? p.reps : null,
  }));
}

/**
 * Month calendar of one program's workouts. Click a day to see it, double-click (or Edit) to open the editor.
 * Copy and paste like a spreadsheet: select a day or a run of days (shift-click, or the week button), Copy, pick a day,
 * Paste. Ctrl/Cmd+C and Ctrl/Cmd+V work too, and text pasted from anywhere (Notes, an email, a PDF) is split into
 * days by headings like "Monday" and into parts by "Warm-up", "Strength", "WOD"... On a computer, drag a day onto
 * another to copy it, or drop text onto a day. Everything pasted is a draft until it's posted; Undo is in the toast.
 */
export function WorkoutCalendar({ base, program, programName, today, month, gridStart, weeks, items, names = DEFAULT_LEVEL_NAMES, initialDay, layout = "month" }: {
  /** "week": one row per day with a fuller preview of each part (same panel, copy and paste). */
  layout?: "month" | "week";
  base: string; program: string; programName: string; today: string; month: string; gridStart: string; weeks: number;
  items: CalWorkout[]; names?: LevelNames; initialDay?: string | null;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const byDay = useMemo(() => new Map(items.map((w) => [w.day, w])), [items]);
  const [sel, setSel] = useState<{ a: string; b: string } | null>(initialDay ? { a: initialDay, b: initialDay } : null);
  const selDays = useMemo(() => (sel ? range(sel.a, sel.b) : []), [sel]);
  const first = selDays[0] ?? null;
  const filled = selDays.filter((d) => byDay.has(d));
  const [pending, setPending] = useState<Pending | null>(null);
  const [replace, setReplace] = useState(false);
  const [drop, setDrop] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string[] | null>(null);
  const rawClip = useSyncExternalStore(clipStore.sub, clipStore.get, () => null);
  const clip = useMemo<Clip | null>(() => { try { return rawClip ? (JSON.parse(rawClip) as Clip) : null; } catch { return null; } }, [rawClip]);
  const root = useRef<HTMLDivElement>(null);
  const days = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i)), [gridStart, weeks]);
  const editHref = (d: string) => `${base}/${d}?program=${program}${byDay.has(d) ? "&edit=1" : ""}`;

  const pick = (d: string, extend = false) => setSel((s) => (extend && s ? { a: s.a, b: d } : { a: d, b: d }));

  // ---------- results ----------
  const report = (r: DaysResult, landed?: string[]) => {
    if (r.error) { toast(r.error, { tone: "error" }); return; }
    const kept = r.kept ?? [];
    const extra = [
      kept.filter((k) => k.why === "taken").length ? `Left ${kept.filter((k) => k.why === "taken").length} day${kept.filter((k) => k.why === "taken").length === 1 ? "" : "s"} that already had a workout.` : "",
      kept.filter((k) => k.why === "scores").length ? `Kept ${kept.filter((k) => k.why === "scores").map((k) => fmtYmd(k.day, { weekday: "short" })).join(", ")} as is: members already logged scores.` : "",
    ].filter(Boolean).join(" ");
    const undo = r.undo && (r.undo.created.length || r.undo.replaced.length) ? r.undo : null;
    toast([r.ok, extra].filter(Boolean).join(" "), undo ? { undo: () => start(async () => { const u = await undoDays(undo); toast(u.error ?? u.ok ?? "Undone.", { tone: u.error ? "error" : "ok" }); router.refresh(); }) } : {});
    const saved = r.saved ?? landed ?? [];
    if (saved.length) setSel({ a: saved[0], b: saved[saved.length - 1] });
    router.refresh();
  };

  // ---------- copy ----------
  const copy = (list: string[]) => {
    const withW = list.filter((d) => byDay.has(d));
    if (!withW.length) { toast("Those days have no workout to copy.", { tone: "error" }); return; }
    const text = daysText(withW.map((d) => byDay.get(d)!), names);
    clipStore.set({ program, programName, start: list[0], days: withW, text });
    void copyText(text); // also on the clipboard as text, for other apps
    toast(`Copied ${withW.length === 1 ? fmtYmd(withW[0]) : `${withW.length} days`}. Pick a day and Paste.`);
  };

  // ---------- paste ----------
  const pasteClip = (c: Clip, anchor: string) => {
    const pairs = c.days.map((d) => ({ from: d, to: addDays(anchor, between(c.start, d)) })).filter((p) => !(p.from === p.to && c.program === program));
    if (!pairs.length) { toast("That's the same day. Pick another day to paste on.", { tone: "error" }); return; }
    if (pairs.some((p) => byDay.has(p.to))) { setReplace(false); setPending({ kind: "copy", clip: c, anchor, pairs }); return; }
    start(async () => report(await copyDays({ fromProgram: c.program, toProgram: program, pairs, replace: false }), pairs.map((p) => p.to)));
  };
  const pasteText = (text: string, anchor: string) => {
    // our own Copy pasted back in here: copy the real workouts (levels, scoring, notes), not their text
    if (clip && norm(text) === norm(clip.text)) { pasteClip(clip, anchor); return; }
    setReplace(false);
    setPending({ kind: "text", anchor, text });
  };

  const remove = async (list: string[]) => {
    const withW = list.filter((d) => byDay.has(d));
    if (!withW.length) return;
    const scored = withW.filter((d) => (byDay.get(d)?.scores ?? 0) > 0);
    const ok = await ask({
      title: withW.length === 1 ? `Delete ${fmtYmd(withW[0])}?` : `Delete ${withW.length} days?`,
      body: scored.length ? `Days where members already logged scores stay (${scored.map((d) => fmtYmd(d, { weekday: "short", month: "numeric", day: "numeric" })).join(", ")}): open the day to delete one of those.` : "The workouts are removed. This can't be undone.",
      confirm: "Delete", danger: true,
    });
    if (!ok) return;
    start(async () => {
      const r = await deleteDays(program, withW);
      toast(r.error ?? r.ok ?? "", { tone: r.error ? "error" : "ok" });
      router.refresh();
    });
  };

  // ---------- keyboard: arrows, shift, Enter, Ctrl/Cmd+C, Ctrl/Cmd+V, Delete, Esc ----------
  const selRef = useRef(sel); const daysRef = useRef(selDays); const fn = useRef({ copy, remove, pasteText, pasteClip });
  useEffect(() => { selRef.current = sel; daysRef.current = selDays; fn.current = { copy, remove, pasteText, pasteClip }; });
  useEffect(() => {
    const mine = (t: EventTarget | null) => !pending && !editable(t) && (t === document.body || !!root.current?.contains(t as Node));
    const key = (e: KeyboardEvent) => {
      if (!mine(e.target) || !selRef.current) return;
      const s = selRef.current, mod = e.metaKey || e.ctrlKey;
      const move = (layout === "week" ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 })[e.key as string];
      if (move && !mod) {
        e.preventDefault();
        const to = addDays(s.b, move);
        setSel(e.shiftKey ? { a: s.a, b: to } : { a: to, b: to });
        requestAnimationFrame(() => (root.current?.querySelector(`[data-cal-day="${to}"]`) as HTMLElement | null)?.focus());
      } else if (e.key === "Enter" && !mod) { e.preventDefault(); router.push(editHref(s.b)); }
      else if (e.key === "Escape") setSel(null);
      else if ((e.key === "Delete" || e.key === "Backspace") && !mod) { e.preventDefault(); void fn.current.remove(daysRef.current); }
      else if (mod && e.key.toLowerCase() === "c") fn.current.copy(daysRef.current);
    };
    const onCopy = (e: ClipboardEvent) => {
      if (!mine(e.target) || !selRef.current) return;
      const list = daysRef.current.map((d) => byDay.get(d)).filter((w): w is CalWorkout => !!w);
      if (list.length && e.clipboardData) { e.clipboardData.setData("text/plain", daysText(list, names)); e.preventDefault(); }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!mine(e.target) || !selRef.current) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      e.preventDefault();
      const at = daysRef.current[0];
      if (text.trim()) fn.current.pasteText(text, at);
      else { const c = clipStore.get(); if (c) fn.current.pasteClip(JSON.parse(c) as Clip, at); }
    };
    document.addEventListener("keydown", key); document.addEventListener("copy", onCopy); document.addEventListener("paste", onPaste);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("copy", onCopy); document.removeEventListener("paste", onPaste); };
  }, [pending, byDay, names, router, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- drag a day onto another (computer) ----------
  const fine = useSyncExternalStore(finePointer.sub, finePointer.get, () => false);
  const onDrop = (e: React.DragEvent, d: string) => {
    e.preventDefault(); setDrop(null);
    const from = dragging; setDragging(null);
    if (from?.length) { pasteClip({ program, programName, start: from[0], days: from.filter((x) => byDay.has(x)), text: "" }, d); return; }
    const text = e.dataTransfer.getData("text/plain");
    if (text.trim()) { pick(d); pasteText(text, d); }
  };

  const monthName = fmtYmd(`${month}-01`, { month: "long", year: "numeric" });
  const weekOf = first ? weekStart(first) : null;
  const weekDrafts = weekOf ? range(weekOf, addDays(weekOf, 6)).filter((d) => byDay.get(d)?.draft).length : 0;

  const clipBar = clip ? (
          <div className="flex items-center gap-2 rounded-xl bg-subtle px-3 py-2 text-sm" data-testid="cal-clip">
            <ClipboardCopy size={15} className="text-muted shrink-0" />
            <span className="min-w-0 flex-1 truncate">Copied: {clip.days.length === 1 ? fmtYmd(clip.days[0]) : `${clip.days.length} days from ${fmtYmd(clip.start, { month: "short", day: "numeric" })}`}{clip.program !== program ? ` (${clip.programName})` : ""}</span>
            <button type="button" onClick={() => clipStore.set(null)} className="h-8 w-8 -mr-1 grid place-items-center rounded-full text-muted hover:bg-line" aria-label="Forget what was copied"><X size={14} /></button>
          </div>
  ) : null;
  const actions = sel && first ? (
          <div className="grid grid-cols-2 gap-2">
            {selDays.length === 1 && <ButtonLink href={editHref(first)} size="sm" className="col-span-2" data-testid="cal-edit">{byDay.has(first) ? <><Pencil size={15} />Edit</> : <><Plus size={15} />Add workout</>}</ButtonLink>}
            <Button variant="outline" size="sm" disabled={!filled.length || busy} onClick={() => copy(selDays)} data-testid="cal-copy"><ClipboardCopy size={15} />Copy</Button>
            <Button variant="outline" size="sm" disabled={!clip || busy} onClick={() => clip && pasteClip(clip, first)} data-testid="cal-paste" title={clip ? "Paste what you copied, starting here" : "Copy a day first"}><ClipboardPaste size={15} />Paste</Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setPending({ kind: "text", anchor: first, text: "" })} data-testid="cal-paste-text"><ClipboardType size={15} />Paste text</Button>
            <Button variant="outline" size="sm" disabled={!filled.length} onClick={async () => { const ok = await copyText(daysText(filled.map((d) => byDay.get(d)!), names)); toast(ok ? "Copied as text. Paste it in a message, a note or the newsletter." : "Couldn't copy. Select the text in the day and copy it.", { tone: ok ? "ok" : "error" }); }} data-testid="cal-copy-text"><FileText size={15} />Copy as text</Button>
            {selDays.length === 1 && <Button variant="outline" size="sm" onClick={() => setSel({ a: weekStart(first), b: addDays(weekStart(first), 6) })} data-testid="cal-select-week"><CalendarRange size={15} />Whole week</Button>}
            <Button variant="ghost" size="sm" disabled={!filled.length || busy} onClick={() => void remove(selDays)} className="text-red-700" data-testid="cal-delete"><Trash2 size={15} />Delete</Button>
            {layout === "month" && weekOf && weekDrafts > 0 && <span className="col-span-2"><PublishWeekButton key={weekOf} program={program} weekStart={weekOf} drafts={weekDrafts} /></span>}
          </div>
  ) : null;

  return (
    <div ref={root} className="grid gap-4 lg:grid-cols-[1fr_330px] items-start" data-testid="workout-calendar" aria-busy={busy || undefined}>
      <div className="min-w-0">
        {(() => {
          // one day: the same button in both layouts (select, shift-select, double-click to edit, drag to copy, drop text)
          const cell = (d: string, children: React.ReactNode, className: string) => {
            const w = byDay.get(d);
            const on = selDays.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} aria-label={`${fmtYmd(d, { weekday: "long", month: "long", day: "numeric" })}${w ? (w.draft ? ", draft" : ", posted") : ", no workout"}`} data-cal-day={d} data-has={w ? (w.draft ? "draft" : "posted") : undefined}
                onClick={(e) => pick(d, e.shiftKey)} onDoubleClick={() => router.push(editHref(d))}
                draggable={fine && !!w}
                onDragStart={(e) => { const group = on && selDays.length > 1 ? selDays : [d]; setDragging(group); e.dataTransfer.effectAllowed = "copy"; e.dataTransfer.setData("text/plain", daysText(group.map((x) => byDay.get(x)).filter((x): x is CalWorkout => !!x), names)); }}
                onDragEnd={() => { setDragging(null); setDrop(null); }}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (drop !== d) setDrop(d); }}
                onDragLeave={() => setDrop((x) => (x === d ? null : x))}
                onDrop={(e) => onDrop(e, d)}
                className={cn("relative text-left border overflow-hidden transition outline-none focus-visible:ring-2 focus-visible:ring-brand", className,
                  on ? "border-brand ring-2 ring-brand/30 bg-brand-soft/40" : "border-line hover:border-line-strong", drop === d && "ring-2 ring-brand border-brand")}>
                {children}
              </button>
            );
          };
          const draftTag = <span className="rounded-full bg-amber-100 text-amber-900 px-1.5 text-[11px] font-medium leading-5">Draft</span>;

          if (layout === "week") return (
            <div className="space-y-2" aria-label={`${programName} workouts, week of ${fmtYmd(gridStart, { month: "short", day: "numeric" })}`} data-cal-layout="week">
              {days.slice(0, 7).map((d) => {
                const w = byDay.get(d);
                const here = selDays.length === 1 && first === d;
                return [cell(d, (
                  <span className="flex flex-col sm:flex-row gap-2 sm:gap-4">
                    <span className="sm:w-20 shrink-0 flex sm:flex-col items-center sm:items-start gap-2 sm:gap-1">
                      <span className="text-sm font-semibold">{fmtYmd(d, { weekday: "short" })} <span className={cn("tabular-nums", d === today && "inline-grid place-items-center h-6 min-w-6 rounded-full bg-brand text-brand-fg px-1")}>{Number(d.slice(8))}</span></span>
                      {w?.draft && draftTag}
                      {w && !w.draft && <span className="text-[11px] text-muted">Posted</span>}
                      {w && w.scores > 0 && <span className="text-[11px] text-muted">{w.scores} score{w.scores === 1 ? "" : "s"}</span>}
                    </span>
                    {w ? (
                      <span className="min-w-0 flex-1">
                        {(w.title || w.benchmark) && <span className="block text-sm font-semibold mb-1">{w.title || w.benchmark}</span>}
                        <span className="grid gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3" data-week-parts>
                          {w.sections.map((s, i) => (
                            <span key={i} className="block min-w-0">
                              <span className="block text-xs font-semibold">{sectionLabel(s)}{formatLine(s) ? <span className="text-muted font-normal"> · {formatLine(s)}</span> : null}</span>
                              <span className="text-xs text-muted whitespace-pre-line line-clamp-4">{s.body}</span>
                            </span>
                          ))}
                        </span>
                      </span>
                    ) : <span className="text-sm text-muted self-center inline-flex items-center gap-1"><Plus size={14} />No workout yet</span>}
                  </span>
                ), "w-full rounded-xl p-3 bg-surface min-h-16"),
                // phones and tablets: the day's buttons right under it (the side panel is only on wide screens)
                here ? <div key={`${d}-actions`} className="lg:hidden rounded-xl border border-brand/40 bg-surface p-3 space-y-2" data-testid="cal-inline-actions">{clipBar}{actions}</div> : null];
              })}
            </div>
          );

          return (
            <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] md:grid-cols-[28px_repeat(7,minmax(0,1fr))] gap-1 md:gap-1.5" aria-label={`${programName} workouts, ${monthName}`} data-cal-layout="month">
              <span className="hidden md:block" />
              {DOW.map((d) => <div key={d} className="text-center text-xs font-medium text-muted pb-1">{d}</div>)}
              {Array.from({ length: weeks }, (_, r) => {
                const wk = days.slice(r * 7, r * 7 + 7);
                return [
                  <button key={`w${r}`} type="button" onClick={() => setSel({ a: wk[0], b: wk[6] })} className="hidden md:grid place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink" title={`Select the week of ${fmtYmd(wk[0], { month: "short", day: "numeric" })}`} aria-label={`Select the week of ${fmtYmd(wk[0], { month: "short", day: "numeric" })}`} data-cal-week={wk[0]}><CalendarRange size={15} /></button>,
                  ...wk.map((d) => {
                    const w = byDay.get(d);
                    const inMonth = d.startsWith(month);
                    const on = selDays.includes(d);
                    return cell(d, (
                      <>
                        <span className="flex items-center gap-1">
                          <span className={cn("text-xs md:text-sm tabular-nums", d === today ? "grid place-items-center h-5 min-w-5 md:h-6 md:min-w-6 rounded-full bg-brand text-brand-fg font-semibold px-1" : inMonth ? "font-semibold" : "")}>
                            {d.endsWith("-01") ? fmtYmd(d, { month: "short", day: "numeric" }) : Number(d.slice(8))}
                          </span>
                          {w?.draft && <span className="hidden md:inline ml-auto">{draftTag}</span>}
                        </span>
                        {w && (
                          <>
                            {/* phone: a bar (solid = posted, outline = draft) */}
                            <span className={cn("md:hidden mt-auto h-1.5 w-full rounded-full", w.draft ? "border border-amber-500" : "bg-brand")} aria-hidden />
                            <span className="hidden md:block mt-1 min-w-0">
                              <span className="text-xs font-semibold leading-4 line-clamp-2 hyphens-auto">{headline(w)}</span>
                              <span className="mt-0.5 text-[11px] leading-4 text-muted line-clamp-2 hyphens-auto">{w.sections.map((s) => sectionLabel(s)).join(" · ")}</span>
                            </span>
                          </>
                        )}
                        {!w && on && <span className="hidden md:flex mt-auto items-center gap-1 text-xs text-muted"><Plus size={13} />Add</span>}
                      </>
                    ), cn("rounded-lg md:rounded-xl p-1 md:p-2 h-14 md:h-auto md:min-h-[7.5rem] flex flex-col", inMonth ? "bg-surface" : "bg-bg/60 text-muted"));
                  }),
                ];
              })}
            </div>
          );
        })()}
        <p className="hidden md:flex mt-2 items-center gap-1.5 text-xs text-muted"><MousePointerClick size={14} />Click a day, shift-click for several. Ctrl+C / Ctrl+V copy and paste (also text from anywhere), drag a day onto another to copy it, double-click to edit.</p>
      </div>

      {/* the selected day(s) */}
      <aside className={cn("lg:sticky lg:top-4 rounded-2xl border border-line bg-surface p-4 space-y-3", layout === "week" && "hidden lg:block")} data-testid="cal-panel">
        {clipBar}
        {!sel ? (
          <div className="text-sm text-muted space-y-2">
            <p className="font-medium text-ink">Pick a day</p>
            <p>Tap a day to see it, edit it, copy it to other days, or paste a workout into it.</p>
            <Button variant="outline" size="sm" onClick={() => { pick(today); setPending({ kind: "text", anchor: today, text: "" }); }} data-testid="cal-paste-text-today"><ClipboardType size={15} />Paste workouts as text</Button>
          </div>
        ) : selDays.length === 1 && first ? (
          <DayPanel w={byDay.get(first) ?? null} day={first} base={base} program={program} />
        ) : (
          <div>
            <h2 className="font-semibold" data-testid="cal-sel-title">{selDays.length} days · {fmtYmd(selDays[0], { month: "short", day: "numeric" })} – {fmtYmd(selDays[selDays.length - 1], { month: "short", day: "numeric" })}</h2>
            <p className="text-sm text-muted">{filled.length} with a workout{filled.filter((d) => byDay.get(d)?.draft).length ? `, ${filled.filter((d) => byDay.get(d)?.draft).length} drafts` : ""}</p>
          </div>
        )}
        {actions}
        {busy && <p className="text-sm text-muted inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Saving…</p>}
      </aside>

      {pending?.kind === "text" && (
        <TextPaste key={pending.anchor} anchor={pending.anchor} initial={pending.text} byDay={byDay} programName={programName} busy={busy} replace={replace} setReplace={setReplace}
          onClose={() => setPending(null)}
          onSave={(chunks) => start(async () => {
            const r = await saveTextDays({ program, replace, days: chunks.map((c) => ({ day: c.day, title: c.title ?? null, sections: partsOf(c.text) })) });
            if (!r.error) setPending(null);
            report(r);
          })} />
      )}
      {pending?.kind === "copy" && (
        <Sheet open onClose={() => setPending(null)} title="Some of these days already have a workout">
          <ul className="space-y-1.5 text-sm" data-testid="cal-conflicts">
            {pending.pairs.map((p) => {
              const w = byDay.get(p.to);
              return (
                <li key={p.to} className="flex items-center gap-2">
                  <span className="font-medium w-28 shrink-0">{fmtYmd(p.to)}</span>
                  {!w ? <span className="text-muted">new</span> : w.scores > 0 ? <span className="text-muted">kept: members logged {w.scores} score{w.scores === 1 ? "" : "s"}</span> : <Badge tone="yellow">has a workout</Badge>}
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => { const p = pending; start(async () => { const r = await copyDays({ fromProgram: p.clip.program, toProgram: program, pairs: p.pairs, replace: true }); setPending(null); report(r); }); }} data-testid="cal-replace">Replace them</Button>
            <Button variant="outline" disabled={busy} onClick={() => { const p = pending; start(async () => { const r = await copyDays({ fromProgram: p.clip.program, toProgram: program, pairs: p.pairs, replace: false }); setPending(null); report(r); }); }} data-testid="cal-skip">Only the empty days</Button>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function DayPanel({ w, day, base, program }: { w: CalWorkout | null; day: string; base: string; program: string }) {
  return (
    <div className="space-y-2" data-testid="cal-day">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold flex-1">{fmtYmd(day, { weekday: "long", month: "short", day: "numeric" })}</h2>
        {w && (w.draft ? <Badge tone="yellow">Draft</Badge> : <Badge tone="green">Posted</Badge>)}
      </div>
      {!w ? <p className="text-sm text-muted">No workout yet. Add one, paste one, or copy another day here.</p> : (
        <>
          {(w.title || w.benchmark) && <p className="text-sm font-semibold">{w.title}{w.benchmark && !(w.title ?? "").includes(w.benchmark) ? <span className="text-muted font-normal">{w.title ? " · " : ""}Benchmark: {w.benchmark}</span> : null}</p>}
          <ol className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
            {w.sections.map((s, i) => (
              <li key={i} className="text-sm">
                <div className="font-medium">{sectionLabel(s)}{formatLine(s) ? <span className="text-muted font-normal"> · {formatLine(s)}</span> : null}</div>
                <p className="text-muted whitespace-pre-line line-clamp-4">{s.body}</p>
              </li>
            ))}
          </ol>
          <div className="flex items-center gap-3 text-sm">
            <Link href={`${base}/${day}?program=${program}`} className="inline-flex items-center gap-1 text-brand-strong hover:underline" data-testid="cal-open"><Eye size={14} />Open{w.scores ? ` · ${w.scores} score${w.scores === 1 ? "" : "s"}` : ""}</Link>
          </div>
        </>
      )}
    </div>
  );
}

function TextPaste({ anchor, initial, byDay, programName, busy, replace, setReplace, onClose, onSave }: {
  anchor: string; initial: string; byDay: Map<string, CalWorkout>; programName: string; busy: boolean; replace: boolean; setReplace: (v: boolean) => void;
  onClose: () => void; onSave: (chunks: { day: string; text: string; title?: string }[]) => void;
}) {
  const [text, setText] = useState(initial);
  const chunks = useMemo(() => splitDays(text, anchor).map((c) => ({ ...c, parts: splitWorkout(c.text) })).filter((c) => c.parts.length), [text, anchor]);
  const taken = chunks.filter((c) => byDay.has(c.day) && !(byDay.get(c.day)!.scores > 0));
  const saving = chunks.filter((c) => !byDay.has(c.day) || (replace && !(byDay.get(c.day)!.scores > 0)));
  return (
    <Sheet open onClose={onClose} title={`Paste workouts · ${programName}`}>
      <p className="mb-2 text-sm text-muted">Paste from Notes, an email, a PDF or a text. Headings like <b>Monday</b> or <b>Tue 12/15</b> split it into days; <b>Warm-up</b>, <b>Strength</b>, <b>WOD</b>… split each day into parts. No day headings? It all goes on {fmtYmd(anchor)}.</p>
      <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} autoFocus aria-label="Pasted workouts" data-testid="cal-text" className="py-2" placeholder={"Monday\nWarm-up\n…\nWOD\n…\n\nTuesday\n…"} />
      {chunks.length > 0 && (
        <ul className="mt-3 space-y-2" data-testid="cal-text-days">
          {chunks.map((c) => {
            const w = byDay.get(c.day);
            return (
              <li key={c.day} className="rounded-xl border border-line p-2.5" data-text-day={c.day}>
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-semibold">{fmtYmd(c.day)}</span>
                  {c.title && <span className="truncate">“{c.title}”</span>}
                  {w ? (w.scores > 0 ? <span className="text-xs text-muted">kept: has scores</span> : <Badge tone="yellow">{replace ? "replaces the workout" : "has a workout: skipped"}</Badge>) : <span className="text-xs text-muted">new</span>}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.parts.map((p, i) => {
                    const s = { ...emptySection(p.kind as SectionKind), format: (p.format || null) as Format | null, cap_min: p.cap_min };
                    return <span key={i} className="rounded-full bg-subtle px-2 py-0.5 text-xs">{sectionLabel(s)}{formatLine(s) ? ` · ${formatLine(s)}` : ""}</span>;
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {taken.length > 0 && (
        <label className="mt-3 flex items-center gap-2 text-sm min-h-10"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="h-5 w-5 accent-[var(--brand)]" data-testid="cal-text-replace" />Replace {taken.length} day{taken.length === 1 ? "" : "s"} that already {taken.length === 1 ? "has" : "have"} a workout</label>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button disabled={busy || !saving.length} onClick={() => onSave(saving.map((c) => ({ day: c.day, text: c.text, title: c.title })))} data-testid="cal-text-save">
          {busy ? <Loader2 size={15} className="animate-spin" /> : null}Save {saving.length || ""} day{saving.length === 1 ? "" : "s"} as draft{saving.length === 1 ? "" : "s"}
        </Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
      <p className="mt-2 text-xs text-muted">Drafts aren&apos;t shown to members until you post them. Open a day afterwards to fine-tune its parts, levels and scoring.</p>
    </Sheet>
  );
}
