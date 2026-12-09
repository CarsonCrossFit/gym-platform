import Link from "next/link";
import { requireContext, DESK } from "@/lib/context";
import { PageHeader, Badge } from "@/components/ui";
import { REPORTS, canSee } from "@/lib/reports";
import { ChevronRight } from "lucide-react";

export const metadata = { title: "Reports" };

export default async function ReportsPage() {
  const ctx = await requireContext(DESK);
  const list = REPORTS.filter((r) => canSee(r, ctx.role));
  const groups = [...new Set(list.map((r) => r.group))];
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" subtitle="Pick a report, then a date range. Every report downloads as a spreadsheet (CSV) and says how its numbers are worked out." />
      {groups.map((g) => (
        <section key={g}>
          <h2 className="text-sm font-semibold text-muted uppercase tracking-wide mb-2">{g}</h2>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {list.filter((r) => r.group === g).map((r) => (
              <Link key={r.key} href={`/admin/reports/${r.key}`} className="group flex items-start gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm transition hover:shadow-md hover:-translate-y-0.5 hover:border-zinc-300">
                <div className="flex-1">
                  <p className="font-semibold flex items-center gap-2">{r.title}{r.soon && <Badge>Coming soon</Badge>}</p>
                  <p className="text-sm text-muted mt-0.5">{r.blurb}</p>
                </div>
                <ChevronRight size={18} className="text-muted mt-0.5 transition group-hover:translate-x-0.5" />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
