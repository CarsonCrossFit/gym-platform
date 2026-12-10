import { fmtYmd } from "@/lib/time";
import { improvement, fmtResult, type YouthTest } from "@/lib/youth";
import { cn } from "@/lib/utils";
import { TrendingUp, TrendingDown } from "lucide-react";

export type TestRow = { tested_on: string; block: string | null; results: Record<string, number>; notes: string | null };

/** The parent progress report: every test day side by side, with change from the first test. */
export function AthleteReport({ name, age, gym, tests, rows, attended8wk, compact }: {
  name: string; age?: number | null; gym?: string; tests: YouthTest[]; rows: TestRow[]; attended8wk?: number | null; compact?: boolean;
}) {
  const used = tests.filter((t) => rows.some((r) => r.results?.[t.key] != null));
  const first = rows[0], last = rows[rows.length - 1];
  return (
    <div className="space-y-4">
      {!compact && (
        <div>
          {gym && <p className="text-sm text-muted">{gym} · Athlete progress report</p>}
          <h1 className="text-2xl font-black tracking-tight">{name}{age != null ? <span className="font-medium text-muted"> · age {age}</span> : null}</h1>
          {attended8wk != null && <p className="text-sm text-muted mt-1">{attended8wk} session{attended8wk === 1 ? "" : "s"} in the last 8 weeks</p>}
        </div>
      )}
      {!rows.length ? <p className="text-sm text-muted">No test results yet. The first test happens at the start of each 8-week block.</p> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface" tabIndex={0} role="region" aria-label="Test results">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-line">
                <th className="px-3 py-2 font-medium">Test</th>
                {rows.map((r) => <th key={r.tested_on} className="px-3 py-2 font-medium whitespace-nowrap">{fmtYmd(r.tested_on, { month: "short", day: "numeric", year: "2-digit" })}{r.block ? <span className="block text-xs">{r.block}</span> : null}</th>)}
                {rows.length > 1 && <th className="px-3 py-2 font-medium">Change</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {used.map((t) => {
                const imp = improvement(t, first.results?.[t.key], last.results?.[t.key]);
                return (
                  <tr key={t.key}>
                    <td className="px-3 py-2 font-medium whitespace-nowrap">{t.label}</td>
                    {rows.map((r) => <td key={r.tested_on} className="px-3 py-2 tabular-nums whitespace-nowrap">{fmtResult(t, r.results?.[t.key])}</td>)}
                    {rows.length > 1 && (
                      <td className={cn("px-3 py-2 whitespace-nowrap font-semibold", imp && imp.diff > 0 ? "text-emerald-700" : imp && imp.diff < 0 ? "text-red-700" : "text-muted")}>
                        {imp ? <span className="inline-flex items-center gap-1">{imp.diff > 0 ? <TrendingUp size={14} /> : imp.diff < 0 ? <TrendingDown size={14} /> : null}{imp.diff > 0 ? "+" : ""}{imp.pct.toFixed(0)}%</span> : "—"}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.filter((r) => r.notes).map((r) => (
        <div key={r.tested_on} className="rounded-xl bg-bg p-3 text-sm"><span className="font-semibold">Coach note, {fmtYmd(r.tested_on, { month: "short", day: "numeric" })}: </span>{r.notes}</div>
      ))}
    </div>
  );
}
