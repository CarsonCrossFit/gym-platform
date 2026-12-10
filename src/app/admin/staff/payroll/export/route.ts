import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/context";
import { has } from "@/lib/plan";
import { supabaseServer } from "@/lib/supabase/server";
import { payrollCSV, type PaySummary } from "@/lib/payroll";

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx || !["owner", "manager"].includes(ctx.role)) return new NextResponse("Only the owner or a manager can export payroll.", { status: 403 });
  if (!has(ctx.account, "payroll")) return new NextResponse("Payroll export isn't part of your plan.", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const day = sp.get("day") ?? new Date().toISOString().slice(0, 10);
  const format = sp.get("format") ?? "simple";
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("payroll_summary", { p_gym: ctx.gymId, p_day: day });
  if (error || !data) return new NextResponse(error?.message ?? "Couldn't load payroll.", { status: 400 });
  const p = data as PaySummary;
  if (!p.sees_all) return new NextResponse("The owner hasn't allowed managers to see staff pay.", { status: 403 });
  const rules = ctx.settings.rules;
  const csv = payrollCSV(p, format, { adpCompany: String(rules.adp_company_code ?? ""), adpEarnings: String(rules.adp_earnings_code ?? "") });
  // Byte-order mark only for the spreadsheet layout (Excel); payroll importers expect plain files.
  return new NextResponse((format === "simple" ? "\uFEFF" : "") + csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="payroll-${format}-${p.starts_on}-to-${p.ends_on}.csv"` },
  });
}
