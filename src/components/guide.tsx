import type { Guide } from "@/lib/help-guides";
import { Card } from "@/components/ui";

/** One role's one-page guide. Prints cleanly on a single sheet. */
export function GuideView({ g, gymName }: { g: Guide; gymName: string }) {
  return (
    <Card className="p-5 sm:p-6 space-y-5 print:shadow-none print:border-0" data-guide={g.key}>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{gymName} · staff guide</p>
        <h2 className="text-xl font-bold mt-1">{g.title}</h2>
        <p className="text-sm text-muted mt-1">{g.intro}</p>
      </div>
      <div className="grid md:grid-cols-2 gap-5">
        {g.sections.map((s) => (
          <section key={s.h}>
            <h3 className="font-semibold mb-1.5">{s.h}</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-ink/90">{s.items.map((i) => <li key={i}>{i}</li>)}</ul>
          </section>
        ))}
      </div>
      <p className="text-xs text-muted">Stuck? Ask the owner or manager. Something broken? Settings &gt; Status shows what&apos;s working.</p>
    </Card>
  );
}
