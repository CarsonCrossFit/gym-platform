import { sectionLabel, liftLabel, SECTION_KINDS, type Section } from "@/lib/workouts";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/utils";

/** A workout's parts, read-only. Coach notes are passed in only on staff screens. */
export function WorkoutView({ sections, notes, big, className, children }: {
  sections: Section[]; notes?: string | null; big?: boolean; className?: string;
  children?: (s: Section, i: number) => React.ReactNode;
}) {
  return (
    <div className={cn("space-y-4", className)}>
      {sections.map((s, i) => (
        <section key={i} className={cn("rounded-2xl border border-line bg-surface", big ? "p-6" : "p-4")}>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("uppercase tracking-wide font-bold text-brand-strong", big ? "text-lg" : "text-xs")}>{SECTION_KINDS.find((k) => k.key === s.kind)?.label}</span>
            {s.title && s.title !== SECTION_KINDS.find((k) => k.key === s.kind)?.label && <span className={cn("font-semibold", big ? "text-2xl" : "")}>{sectionLabel(s)}</span>}
            {s.cap_min ? <Badge>{s.cap_min} min cap</Badge> : null}
            {s.lift ? <Badge tone="violet">{liftLabel(s.lift)}{s.reps && s.reps > 1 ? ` · ${s.reps}RM` : ""}</Badge> : null}
          </div>
          {s.body && <p className={cn("whitespace-pre-line mt-2 leading-relaxed", big ? "text-3xl leading-snug" : "")}>{s.body}</p>}
          {s.scaling && <p className={cn("mt-2 text-muted whitespace-pre-line", big ? "text-xl" : "text-sm")}><span className="font-semibold text-ink">Scaling: </span>{s.scaling}</p>}
          {children?.(s, i)}
        </section>
      ))}
      {notes ? (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-amber-800">Coach notes (members don&apos;t see these)</div>
          <p className="whitespace-pre-line mt-1 text-sm">{notes}</p>
        </section>
      ) : null}
    </div>
  );
}
