import { sectionLabel, liftLabel, SECTION_KINDS, formatLine, hasLevels, levelColumns, DEFAULT_LEVELS, type Level, type Section } from "@/lib/workouts";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

/** A workout's parts, read-only. Coach notes are passed in only on staff screens. */
export function WorkoutView({ sections, notes, big, bare, className, cardClassName, wideLevels, only, children, fold, names = DEFAULT_LEVELS }: {
  /** The gym's level names (Rx / Scaled / Foundations by default). */
  names?: Level[];
  sections: Section[]; notes?: string | null; big?: boolean; className?: string; cardClassName?: string;
  /** No card frame (the TV board draws its own). */
  bare?: boolean;
  /** In a grid, let a part with Rx/Scaled/Foundations take two columns. */
  wideLevels?: boolean;
  /** Show only these part numbers (the TV's show/hide chips). */
  only?: number[];
  children?: (s: Section, i: number) => React.ReactNode;
  /** Member app: each part folds by tapping its heading; these kinds start folded (FoldMemory saves the choice). */
  fold?: { closed: string[] };
}) {
  return (
    <div className={cn("space-y-4", className)}>
      {sections.map((s, i) => {
        if (only && !only.includes(i)) return null;
        const kindLabel = SECTION_KINDS.find((k) => k.key === s.kind)?.label ?? "Part";
        const fmt = formatLine(s);
        return (
          fold ? (
            <details key={i} data-view-part={i} data-fold-kind={s.kind} open={!fold.closed.includes(s.kind)} className={cn("group", cn(!bare && "rounded-2xl border border-line bg-surface", !bare && (big ? "p-6" : "p-4"), cardClassName, wideLevels && hasLevels(s) && !s.stack && "[grid-column:span_2]"))}>
              <summary className="flex cursor-pointer list-none items-center gap-2 -m-2 p-2 rounded-xl [&::-webkit-details-marker]:hidden" data-fold-head>
                <span className="flex flex-1 flex-wrap items-center gap-2"><span className={cn("font-bold text-brand-strong", big ? "text-[1.1em]" : "text-xs")}>{kindLabel}</span>
              {s.title && s.title !== kindLabel && <span className={cn("font-semibold", big ? "text-[1.5em]" : "")}>{sectionLabel(s)}</span>}
              {fmt ? <Badge tone="brand" className={big ? "text-[0.8em] px-[0.6em] py-[0.15em] bg-brand text-brand-fg ring-0" : ""}>{fmt}</Badge> : null}
              {s.lift ? <Badge tone="violet" className={big ? "text-[0.8em] px-[0.6em] py-[0.15em] bg-violet-600 text-white ring-0" : ""}>{liftLabel(s.lift)}{s.reps && s.reps > 1 ? ` · ${s.reps}RM` : ""}</Badge> : null}
                </span>
                <span className="text-xs text-muted group-open:hidden">Show</span>
                <ChevronDown size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div>
            {hasLevels(s) ? <LevelBlocks s={s} names={names} big={big} /> : s.body ? <p className={cn("whitespace-pre-line mt-2 leading-relaxed", big ? "text-[2em] leading-snug" : "")}>{s.body}</p> : null}
            {s.scaling && <p className={cn("mt-2 text-muted whitespace-pre-line", big ? "text-[1.25em]" : "text-sm")}><span className="font-semibold text-ink">Scaling: </span>{s.scaling}</p>}
            {children?.(s, i)}
              </div>
            </details>
          ) : (
          <section key={i} data-view-part={i} className={cn(!bare && "rounded-2xl border border-line bg-surface", !bare && (big ? "p-6" : "p-4"), cardClassName, wideLevels && hasLevels(s) && !s.stack && "[grid-column:span_2]")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("font-bold text-brand-strong", big ? "text-[1.1em]" : "text-xs")}>{kindLabel}</span>
              {s.title && s.title !== kindLabel && <span className={cn("font-semibold", big ? "text-[1.5em]" : "")}>{sectionLabel(s)}</span>}
              {fmt ? <Badge tone="brand" className={big ? "text-[0.8em] px-[0.6em] py-[0.15em] bg-brand text-brand-fg ring-0" : ""}>{fmt}</Badge> : null}
              {s.lift ? <Badge tone="violet" className={big ? "text-[0.8em] px-[0.6em] py-[0.15em] bg-violet-600 text-white ring-0" : ""}>{liftLabel(s.lift)}{s.reps && s.reps > 1 ? ` · ${s.reps}RM` : ""}</Badge> : null}
            </div>
            {hasLevels(s) ? <LevelBlocks s={s} names={names} big={big} /> : s.body ? <p className={cn("whitespace-pre-line mt-2 leading-relaxed", big ? "text-[2em] leading-snug" : "")}>{s.body}</p> : null}
            {s.scaling && <p className={cn("mt-2 text-muted whitespace-pre-line", big ? "text-[1.25em]" : "text-sm")}><span className="font-semibold text-ink">Scaling: </span>{s.scaling}</p>}
            {children?.(s, i)}
          </section>
          )
        );
      })}
      {notes ? (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <div className="text-xs font-bold text-amber-800">Coach notes (members don&apos;t see these)</div>
          <p className="whitespace-pre-line mt-1 text-sm">{notes}</p>
        </section>
      ) : null}
    </div>
  );
}

// literal class names so Tailwind keeps them
const SIDE: Record<number, string> = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 lg:grid-cols-5", 6: "sm:grid-cols-3 lg:grid-cols-6" };
const SIDE_BIG: Record<number, string> = { 1: "", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4", 5: "grid-cols-5", 6: "grid-cols-6" };

/** One box per level, in the gym's order (side by side, or stacked when the part says so). */
function LevelBlocks({ s, names, big }: { s: Section; names: Level[]; big?: boolean }) {
  const cols = levelColumns(s, names);
  const main = cols.find((c) => c.main)?.name ?? "";
  const n = Math.min(6, cols.length);
  return (
    <div className={cn("grid gap-3 mt-2", s.stack ? "grid-cols-1" : big ? SIDE_BIG[n] : SIDE[n])} data-levels={s.stack ? "stacked" : "side"}>
      {cols.map((c) => (
        <div key={c.key} className={cn("rounded-xl bg-bg", big ? "p-[0.6em]" : "p-3")} data-level={c.key}>
          <div className={cn("font-bold text-muted", big ? "text-[0.8em]" : "text-xs")}>{c.name}</div>
          <p className={cn("whitespace-pre-line mt-1 leading-relaxed", big ? "text-[1.45em] leading-snug" : "")}>{c.text || `Same as ${main}`}</p>
        </div>
      ))}
    </div>
  );
}
