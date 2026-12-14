import { sectionLabel, liftLabel, SECTION_KINDS, formatLine, hasLevels, DEFAULT_LEVEL_NAMES, type LevelNames, type Section } from "@/lib/workouts";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

/** A workout's parts, read-only. Coach notes are passed in only on staff screens. */
export function WorkoutView({ sections, notes, big, bare, className, cardClassName, wideLevels, only, children, fold, names = DEFAULT_LEVEL_NAMES }: {
  /** The gym's level names (Rx / Scaled / Foundations by default). */
  names?: LevelNames;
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
            {hasLevels(s) ? (
              <div className={cn("grid gap-3 mt-2", s.stack ? "grid-cols-1" : big ? "grid-cols-3" : "sm:grid-cols-3")} data-levels={s.stack ? "stacked" : "side"}>
                {[[names.rx, s.body], [names.scaled, s.levels?.scaled], [names.foundations, s.levels?.foundations]].map(([label, text]) => (
                  <div key={label} className={cn("rounded-xl bg-bg", big ? "p-[0.6em]" : "p-3")}>
                    <div className={cn("font-bold text-muted", big ? "text-[0.8em]" : "text-xs")}>{label}</div>
                    <p className={cn("whitespace-pre-line mt-1 leading-relaxed", big ? "text-[1.45em] leading-snug" : "")}>{text || `Same as ${names.rx}`}</p>
                  </div>
                ))}
              </div>
            ) : s.body ? <p className={cn("whitespace-pre-line mt-2 leading-relaxed", big ? "text-[2em] leading-snug" : "")}>{s.body}</p> : null}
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
            {hasLevels(s) ? (
              <div className={cn("grid gap-3 mt-2", s.stack ? "grid-cols-1" : big ? "grid-cols-3" : "sm:grid-cols-3")} data-levels={s.stack ? "stacked" : "side"}>
                {[[names.rx, s.body], [names.scaled, s.levels?.scaled], [names.foundations, s.levels?.foundations]].map(([label, text]) => (
                  <div key={label} className={cn("rounded-xl bg-bg", big ? "p-[0.6em]" : "p-3")}>
                    <div className={cn("font-bold text-muted", big ? "text-[0.8em]" : "text-xs")}>{label}</div>
                    <p className={cn("whitespace-pre-line mt-1 leading-relaxed", big ? "text-[1.45em] leading-snug" : "")}>{text || `Same as ${names.rx}`}</p>
                  </div>
                ))}
              </div>
            ) : s.body ? <p className={cn("whitespace-pre-line mt-2 leading-relaxed", big ? "text-[2em] leading-snug" : "")}>{s.body}</p> : null}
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
