import { Card, PageHeader } from "@/components/ui";
import { Construction } from "lucide-react";

export function ComingSoon({ title, phase, items }: { title: string; phase: number; items: string[] }) {
  return (
    <>
      <PageHeader title={title} />
      <Card className="p-8 max-w-2xl">
        <div className="flex items-start gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-strong"><Construction size={22} /></div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-brand">Coming in Phase {phase}</p>
            <h2 className="text-lg font-bold mt-1">{title} is next on the build list</h2>
            <ul className="mt-3 space-y-1.5 text-sm text-muted list-disc pl-5">
              {items.map((i) => <li key={i}>{i}</li>)}
            </ul>
          </div>
        </div>
      </Card>
    </>
  );
}
