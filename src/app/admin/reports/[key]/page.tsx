import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext, DESK } from "@/lib/context";
import { Card, CardHeader, PageHeader, Notice, Empty, buttonClass } from "@/components/ui";
import { ShowMore } from "@/components/show-more";
import { BarChart, HeatMap, Funnel } from "@/components/report-charts";
import { PRESETS, fmtCell, type Table } from "@/lib/reports";
import { cn } from "@/lib/utils";
import { Download, Info } from "lucide-react";
import { loadReport, type ReportQuery } from "./load";
import { SetCrumb } from "@/components/breadcrumbs";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { REPORTS } = await import("@/lib/reports");
  const { key } = await params;
  return { title: REPORTS.find((r) => r.key === key)?.title ?? "Report" };
}

const MAX_ROWS = 200;

export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<ReportQuery> }) {
  const ctx = await requireContext(DESK);
  const { key } = await params;
  const sp = await searchParams;
  const r = await loadReport(ctx, key, sp);
  if (!r.def) notFound();
  const { def, range, filters, result, error } = r;
  const base = `/admin/reports/${key}`;
  const filterQs = Object.entries(filters).map(([k, v]) => `&f_${k}=${encodeURIComponent(v)}`).join("");
  const rangeQs = range.preset === "custom" ? `from=${range.from}&to=${range.to}` : `preset=${range.preset}`;
  const exportHref = (t: number) => `${base}/export?${rangeQs}${filterQs}&t=${t}`;

  return (
    <div className="space-y-5">
      <SetCrumb id={key} label={def.title} />
      <PageHeader title={def.title} subtitle={def.blurb}
        actions={key === "accounting" && result ? <a href={`${base}/export?${rangeQs}&format=xero`} className={buttonClass("primary")}><Download size={16} />Xero journal</a> : undefined} />

      {/* Date range + filters (plain GET forms, so every view has its own link) */}
      <Card className="p-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Date range">
          {PRESETS.map((p) => (
            <Link key={p.key} href={`${base}?preset=${p.key}${filterQs}`} scroll={false}
              className={cn("h-9 px-3 inline-flex items-center rounded-lg text-sm font-medium border", range.preset === p.key ? "bg-ink text-white border-ink" : "border-line hover:bg-bg")}
              aria-current={range.preset === p.key ? "true" : undefined}>{p.label}</Link>
          ))}
        </div>
        <form action={base} className="flex flex-wrap items-center gap-2 ml-auto">
          <label className="text-sm text-muted" htmlFor="from">From</label>
          <input id="from" type="date" name="from" defaultValue={range.from} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" />
          <label className="text-sm text-muted" htmlFor="to">to</label>
          <input id="to" type="date" name="to" defaultValue={range.to} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" />
          {(result?.filters ?? []).map((f) => (
            <select key={f.key} name={`f_${f.key}`} defaultValue={filters[f.key] ?? ""} aria-label={f.label} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
              <option value="">All {f.label.toLowerCase()}s</option>
              {f.options.map((o) => <option key={o} value={o}>{o.replaceAll("_", " ")}</option>)}
            </select>
          ))}
          <button className={buttonClass("outline", "sm")}>Apply</button>
        </form>
      </Card>

      {def.soon && <Empty title="Coming soon" body={def.soon} />}
      {error && <Notice tone="red" title="This report couldn't load">{error}</Notice>}

      {result && (
        <>
          {!!result.summary?.length && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {result.summary.map((s) => (
                <div key={s.label} className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-xs font-medium text-muted">{s.label}</p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{fmtCell(s.value, s.fmt)}</p>
                </div>
              ))}
            </div>
          )}

          {result.funnel && (
            <Card><CardHeader title="Funnel" subtitle="Each step as a share of all leads" /><Funnel steps={result.funnel} /></Card>
          )}

          {result.chart && result.tables[result.chart.table]?.rows.length > 0 && (
            <Card>
              <CardHeader title={result.tables[result.chart.table].title} />
              <BarChart rows={result.tables[result.chart.table].rows} x={result.chart.x} y={result.chart.y} fmt={result.chart.fmt}
                xFmt={result.tables[result.chart.table].columns.find((c) => c.key === result.chart!.x)?.fmt} />
            </Card>
          )}

          {result.heatmap && (
            <Card><CardHeader title="When people come in" subtitle="Check-ins by day and hour" /><HeatMap cells={result.heatmap.cells} /></Card>
          )}

          {result.tables.map((t, i) => <ReportTable key={t.title} t={t} href={exportHref(i)} />)}

          {result.note && (
            <div className="flex gap-3 rounded-2xl border border-line bg-surface p-4 text-sm">
              <Info size={18} className="text-muted shrink-0 mt-0.5" />
              <div><p className="font-semibold">How this is calculated</p><p className="text-muted mt-0.5">{result.note}</p></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ReportTable({ t, href }: { t: Table; href: string }) {
  const rows = t.rows.slice(0, MAX_ROWS);
  return (
    <Card>
      <CardHeader title={t.title} subtitle={`${t.rows.length} row${t.rows.length === 1 ? "" : "s"}${t.rows.length > MAX_ROWS ? `, first ${MAX_ROWS} shown` : ""}`}
        action={<a href={href} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-strong"><Download size={15} />CSV</a>} />
      {t.rows.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Nothing in this date range.</p> : (
        <div className="overflow-x-auto pb-2" tabIndex={0} role="region" aria-label="Report table">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted border-y border-line">
                {t.columns.map((c) => <th key={c.key} scope="col" className={cn("px-5 py-2 font-medium whitespace-nowrap", c.fmt !== "text" && c.fmt !== "date" && c.fmt !== "datetime" && c.fmt !== "month" && "text-right")}>{c.label}</th>)}
              </tr>
            </thead>
            <ShowMore as="tbody" className="divide-y divide-line" first={10} step={25} noun="rows">
              {rows.map((r, i) => (
                <tr key={i} className="hover:bg-bg">
                  {t.columns.map((c, ci) => {
                    const v = fmtCell(r[c.key], c.fmt);
                    const num = c.fmt !== "text" && c.fmt !== "date" && c.fmt !== "datetime" && c.fmt !== "month";
                    return (
                      <td key={c.key} className={cn("px-5 py-2 whitespace-nowrap", num && "text-right tabular-nums")}>
                        {r.person_id && (c.key === "who" || ci === 0) ? <Link href={`/admin/people/${r.person_id}`} className="font-medium hover:underline">{v}</Link> : v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </ShowMore>
          </table>
        </div>
      )}
    </Card>
  );
}
