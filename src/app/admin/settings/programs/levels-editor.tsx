"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from "lucide-react";
import { Button, Card, CardHeader, Input } from "@/components/ui";
import { toast } from "@/components/toast";
import { cn } from "@/lib/utils";
import { MAX_LEVELS, type Level } from "@/lib/workouts";
import { saveLevels } from "../actions";

type Row = { id: string; key: string | null; name: string };
type Usage = Record<string, { scores: number; workouts: number }>;

const PRESETS: { label: string; names: string[] }[] = [
  { label: "Rx / Scaled / Foundations", names: ["Rx", "Scaled", "Foundations"] },
  { label: "Advanced / Intermediate / Beginner", names: ["Advanced", "Intermediate", "Beginner"] },
  { label: "Rx / Scaled", names: ["Rx", "Scaled"] },
  { label: "Rx+ / Rx / Scaled / Beginner", names: ["Rx+", "Rx", "Scaled", "Beginner"] },
];

let seq = 0;
const rowId = () => `r${++seq}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * Settings > Workout levels & hours: the gym's workout levels, top first. Add, rename, reorder and remove;
 * the list saves on its own (separate from business hours).
 */
export function LevelsEditor({ levels, usage }: { levels: Level[]; usage: Usage }) {
  const router = useRouter();
  const start = () => levels.filter((l) => !l.retired).map((l) => ({ id: rowId(), key: l.key, name: l.name }));
  const [rows, setRows] = useState<Row[]>(start);
  const [retired, setRetired] = useState<Level[]>(() => levels.filter((l) => l.retired));
  const [saved, setSaved] = useState(() => JSON.stringify(start().map((r) => [r.key, r.name])));
  const [error, setError] = useState<string | null>(null);
  const [pending, startSave] = useTransition();
  const list = useRef<HTMLOListElement>(null);

  const used = (key: string | null) => (key ? usage[key] : undefined);
  const inUse = (key: string | null) => { const u = used(key); return !!u && u.scores + u.workouts > 0; };
  const original = (key: string | null) => levels.find((l) => l.key === key);
  // Levels taken off the list in this edit that will be kept as retired on save.
  const leaving = levels.filter((l) => !l.retired && !rows.some((r) => r.key === l.key) && inUse(l.key));
  const dirty = JSON.stringify(rows.map((r) => [r.key, r.name.trim()])) !== saved;
  const names = rows.map((r) => r.name.trim().toLowerCase());
  const dupes = new Set(names.filter((n, i) => n && names.indexOf(n) !== i));
  const full = rows.length >= MAX_LEVELS;

  const focusRow = (i: number) => setTimeout(() => list.current?.querySelectorAll<HTMLInputElement>("input")[i]?.focus(), 0);
  const setName = (id: string, name: string) => { setError(null); setRows((rs) => rs.map((r) => (r.id === id ? { ...r, name } : r))); };
  const move = (i: number, by: number) => setRows((rs) => {
    const j = i + by;
    if (j < 0 || j >= rs.length) return rs;
    const out = [...rs]; [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
  const remove = (id: string) => { setError(null); setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : rs)); };
  const add = () => { if (full) return; setRows((rs) => [...rs, { id: rowId(), key: null, name: "" }]); focusRow(rows.length); };
  const bringBack = (l: Level) => {
    if (full) return;
    setRows((rs) => [...rs, { id: rowId(), key: l.key, name: l.name }]);
    setRetired((rs) => rs.filter((r) => r.key !== l.key));
  };
  const undoLeave = (l: Level) => { if (!full) setRows((rs) => [...rs, { id: rowId(), key: l.key, name: l.name }]); };
  // A preset renames the rows in place (so scores carry over), then adds or removes rows to match.
  const preset = (namesIn: string[]) => {
    setError(null);
    setRows((rs) => namesIn.map((n, i) => (rs[i] ? { ...rs[i], name: n } : { id: rowId(), key: null, name: n })));
  };

  const save = () => {
    if (rows.some((r) => !r.name.trim())) { setError("Give every level a name, or remove the empty one."); return; }
    if (dupes.size) { setError("Two levels have the same name. Give each its own name."); return; }
    startSave(async () => {
      const r = await saveLevels(rows.map((x) => ({ key: x.key, name: x.name.trim() })));
      if (r?.error) { setError(r.error); return; }
      if (r?.levels) {
        const next = r.levels.filter((l) => !l.retired).map((l) => ({ id: rowId(), key: l.key, name: l.name }));
        setRows(next);
        setRetired(r.levels.filter((l) => l.retired));
        setSaved(JSON.stringify(next.map((x) => [x.key, x.name])));
      }
      toast(r?.ok ?? "Levels saved");
      router.refresh();
    });
  };

  const preview = rows.map((r) => r.name.trim()).filter(Boolean);
  return (
    <Card data-testid="levels-editor">
      <CardHeader title="Workout levels"
        subtitle="The versions you write for each workout, top level first. Members pick one when they log a score, and leaderboards group by it in this order." />
      <div className="px-5 pb-5 space-y-4">
        <ol ref={list} className="space-y-2" aria-label="Workout levels, top first">
          {rows.map((r, i) => {
            const u = used(r.key), was = original(r.key);
            return (
              <li key={r.id} className="flex items-start gap-2" data-level-row={r.key ?? "new"}>
                <span className="mt-2 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-subtle text-xs font-semibold text-muted sm:mt-1.5 pointer-coarse:mt-2" aria-hidden>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <Input value={r.name} onChange={(e) => setName(r.id, e.target.value)} maxLength={24} aria-label={`Level ${i + 1} name`}
                    placeholder={i === 0 ? "Top level, e.g. Rx" : "e.g. Scaled, Beginner, Masters"} aria-invalid={dupes.has(r.name.trim().toLowerCase()) || undefined}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (i === rows.length - 1 && r.name.trim()) add(); else focusRow(i + 1); } }} />
                  <p className="mt-0.5 text-xs text-muted">
                    {i === 0 ? "Top level · " : ""}
                    {r.key === null ? "New" : u?.scores ? plural(u.scores, "score") : "No scores yet"}
                    {was && r.name.trim() && was.name !== r.name.trim() ? ` · was "${was.name}"` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center self-start">
                  <Button type="button" variant="ghost" size="sm" className="w-11 px-0" aria-label={`Move ${r.name || "level"} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></Button>
                  <Button type="button" variant="ghost" size="sm" className="w-11 px-0" aria-label={`Move ${r.name || "level"} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></Button>
                  <Button type="button" variant="ghost" size="sm" className="w-11 px-0 text-red-700" aria-label={`Remove ${r.name || "level"}`}
                    disabled={rows.length === 1} title={rows.length === 1 ? "Every gym needs at least one level" : undefined} onClick={() => remove(r.id)}><X size={16} /></Button>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={add} disabled={full} title={full ? `Up to ${MAX_LEVELS} levels` : undefined} data-testid="add-level">
            <Plus size={16} aria-hidden /> Add a level
          </Button>
          <span className="text-xs text-muted">{full ? `That's the most (${MAX_LEVELS}).` : "1 to 6 levels. Use the arrows to change the order."}</span>
        </div>

        {leaving.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" role="status">
            {leaving.map((l) => {
              const u = used(l.key)!;
              return (
                <p key={l.key} className="flex flex-wrap items-center gap-x-2">
                  <span><b>{l.name}</b> has {[u.scores ? plural(u.scores, "score") : "", u.workouts ? plural(u.workouts, "workout") : ""].filter(Boolean).join(" and ")}. It will stay on those, but members won&apos;t be able to pick it.</span>
                  <button type="button" className="underline min-h-11" onClick={() => undoLeave(l)}>Undo</button>
                </p>
              );
            })}
          </div>
        )}

        <div>
          <p className="text-xs font-medium text-muted mb-1.5">Quick start (renames your levels in order, so scores carry over)</p>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => preset(p.names)}
                className="rounded-full border border-line px-3 min-h-11 sm:min-h-9 text-sm hover:bg-subtle">{p.label}</button>
            ))}
            <button type="button" onClick={() => setRows((rs) => rs.slice(0, 1))} className="rounded-full border border-line px-3 min-h-11 sm:min-h-9 text-sm hover:bg-subtle">Just one level</button>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-subtle/60 p-3" data-testid="levels-preview">
          <p className="text-xs font-medium text-muted mb-2">What members see when they log a score</p>
          {preview.length > 1 ? (
            <div className="flex flex-wrap gap-1.5" aria-hidden>
              {preview.map((n, i) => (
                <span key={`${n}${i}`} className={cn("rounded-lg border px-3 py-1.5 text-sm", i === 0 ? "border-ink bg-ink text-surface" : "border-line-strong bg-surface")}>{n}</span>
              ))}
            </div>
          ) : (
            <p className="text-sm">No level picker. Everyone logs the same workout{preview[0] ? ` (${preview[0]})` : ""}.</p>
          )}
        </div>

        {retired.length > 0 && (
          <div data-testid="retired-levels">
            <p className="text-xs font-medium text-muted mb-1">Retired (kept on old scores, not offered)</p>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {retired.map((l) => (
                <li key={l.key} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                  <span>{l.name}{used(l.key)?.scores ? <span className="text-muted"> · {plural(used(l.key)!.scores, "score")}</span> : null}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => bringBack(l)} disabled={full} title={full ? `Up to ${MAX_LEVELS} levels` : undefined}>
                    <RotateCcw size={14} aria-hidden /> Bring back
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} busy={pending ? "Saving…" : undefined} disabled={!dirty || pending} data-testid="save-levels">Save levels</Button>
          {dirty && !pending && <Button type="button" variant="ghost" onClick={() => { setRows(start()); setRetired(levels.filter((l) => l.retired)); setError(null); }}>Undo changes</Button>}
          <span className="text-xs text-muted">Renaming or reordering keeps every score already logged.</span>
        </div>
      </div>
    </Card>
  );
}
