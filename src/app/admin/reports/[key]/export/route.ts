import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/context";
import { tableCSV, xeroCodes, xeroJournalCSV } from "@/lib/reports";
import { loadReport } from "../load";

export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in first.", { status: 401 });
  const { key } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const r = await loadReport(ctx, key, sp);
  if (!r.def) return new NextResponse("You can't open this report.", { status: 403 });
  if (r.error || !r.result) return new NextResponse(r.error ?? "Nothing to export.", { status: 400 });
  let csv: string, name: string;
  if (sp.format === "xero") {
    if (key !== "accounting") return new NextResponse("Only the daily summary exports to Xero.", { status: 400 });
    csv = xeroJournalCSV(r.result.tables[0]?.rows ?? [], xeroCodes(ctx.settings.rules), ctx.gymName);
    name = `xero-journal-${r.range.from}-to-${r.range.to}.csv`;
  } else {
    const t = r.result.tables[Number(sp.t ?? 0)] ?? r.result.tables[0];
    if (!t) return new NextResponse("Nothing to export.", { status: 400 });
    csv = tableCSV(t);
    name = `${key}-${t.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${r.range.from}-to-${r.range.to}.csv`;
  }
  // Excel wants a byte-order mark to read accents; Xero's importer doesn't.
  return new NextResponse((sp.format === "xero" ? "" : "\uFEFF") + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
