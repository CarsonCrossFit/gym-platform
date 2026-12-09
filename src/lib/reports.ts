import type { Role } from "./types";

/** Report results come from the database function public.report(). */
export type Fmt = "text" | "int" | "num" | "money" | "pct" | "date" | "datetime" | "month";
export type Column = { key: string; label: string; fmt: Fmt };
export type Table = { title: string; columns: Column[]; rows: Record<string, unknown>[] };
export type ReportResult = {
  summary?: { label: string; value: unknown; fmt: Fmt }[];
  tables: Table[];
  chart?: { type: "bar" | "line"; table: number; x: string; y: string; fmt: Fmt };
  heatmap?: { cells: { dow: number; hour: number; n: number }[] };
  funnel?: { label: string; n: number }[];
  filters?: { key: string; label: string; options: string[] }[];
  note?: string;
};

export type ReportDef = { key: string; title: string; blurb: string; group: string; money?: boolean; adminOnly?: boolean; soon?: string };

export const REPORTS: ReportDef[] = [
  { key: "revenue", group: "Money", title: "Revenue", blurb: "Collected by day or month, refunds, failed payments, by plan and program.", money: true },
  { key: "payments", group: "Money", title: "Payments & refunds", blurb: "Every payment with status, method, refunds and Stripe fees.", money: true },
  { key: "memberships", group: "Money", title: "Memberships by plan", blurb: "Paying members and MRR per plan, started and ended in the range.", money: true },
  { key: "accounting", group: "Money", title: "Daily summary for Xero", blurb: "One line per day, with a manual-journal file Xero can import.", money: true },
  { key: "churn", group: "Members", title: "Churn & cancel reasons", blurb: "Monthly churn, who cancelled and why." },
  { key: "activation", group: "Members", title: "New member activation", blurb: "Visits in each new member's first 30 days." },
  { key: "retention", group: "Members", title: "Retention by join month", blurb: "Share of each month's new members still paying 1 to 6 months later." },
  { key: "at_risk", group: "Members", title: "At-risk outcomes", blurb: "Members who went yellow or red: were they contacted, did they come back?" },
  { key: "attendance", group: "Attendance", title: "Attendance", blurb: "Visits by class, coach, day and time, with a heat map." },
  { key: "classes", group: "Attendance", title: "Class fill, no-shows & late cancels", blurb: "Fill rate per class time, plus who no-shows or cancels late." },
  { key: "leads", group: "Leads", title: "Lead sources & conversion", blurb: "Leads to intros to members, by source." },
  { key: "hours", group: "Staff", title: "Coach hours", blurb: "Classes, PT, intros and other hours per staff member.", adminOnly: true },
  { key: "retail", group: "Staff", title: "Retail sales", blurb: "Store sales by product and staff member.", money: true, soon: "The store arrives in the next phase." },
];

export function canSee(def: ReportDef, role: Role) {
  if (def.money || def.adminOnly) return role === "owner" || role === "manager";
  return role === "owner" || role === "manager" || role === "front_desk";
}

export const PRESETS = [
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "mtd", label: "This month" },
  { key: "lm", label: "Last month" },
  { key: "90d", label: "Last 90 days" },
  { key: "ytd", label: "This year" },
  { key: "12m", label: "Last 12 months" },
] as const;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const shift = (s: string, days: number) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return ymd(d); };

/** Date range from ?preset= or ?from=&to= (YYYY-MM-DD, in the gym's time zone). */
export function rangeFrom(sp: { preset?: string; from?: string; to?: string }, today: string, fallback = "30d") {
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (ok(sp.from) && ok(sp.to) && !sp.preset) return { from: sp.from!, to: sp.to!, preset: "custom" };
  const p = sp.preset || fallback;
  const [y, m] = today.split("-").map(Number);
  const first = `${today.slice(0, 7)}-01`;
  switch (p) {
    case "7d": return { from: shift(today, -6), to: today, preset: p };
    case "mtd": return { from: first, to: today, preset: p };
    case "lm": { const lmFirst = ymd(new Date(Date.UTC(y, m - 2, 1))); return { from: lmFirst, to: shift(first, -1), preset: p }; }
    case "90d": return { from: shift(today, -89), to: today, preset: p };
    case "ytd": return { from: `${y}-01-01`, to: today, preset: p };
    case "12m": return { from: ymd(new Date(Date.UTC(y - 1, m, 1))), to: today, preset: p };
    default: return { from: shift(today, -29), to: today, preset: "30d" };
  }
}

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** A cell for the screen. */
export function fmtCell(v: unknown, fmt: Fmt): string {
  if (v == null || v === "") return "—";
  switch (fmt) {
    case "money": return usd(Number(v));
    case "int": return Number(v).toLocaleString("en-US");
    case "num": return Number(v).toLocaleString("en-US", { maximumFractionDigits: 1 });
    case "pct": return `${Number(v).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    case "date": return new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    case "month": return new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    case "datetime": return new Date(String(v)).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    default: return String(v);
  }
}

/** A cell for a CSV file: plain numbers (dollars with 2 decimals) so spreadsheets can add them up. */
export function csvCell(v: unknown, fmt: Fmt): string {
  if (v == null) return "";
  if (fmt === "money") return (Number(v) / 100).toFixed(2);
  if (fmt === "date" || fmt === "month") return String(v).slice(0, 10);
  return String(v);
}

export function csvEscape(s: string) {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tableCSV(t: Table) {
  const head = t.columns.map((c) => csvEscape(c.label + (c.fmt === "money" ? " ($)" : c.fmt === "pct" ? " (%)" : ""))).join(",");
  const body = t.rows.map((r) => t.columns.map((c) => csvEscape(csvCell(r[c.key], c.fmt))).join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

export type XeroCodes = { sales: string; refunds: string; fees: string; clearing: string; cash: string; tax: string };
export function xeroCodes(rules: Record<string, unknown>): XeroCodes {
  const s = (k: string, d: string) => String(rules[k] ?? "").trim() || d;
  return {
    sales: s("xero_sales_code", "4100"), refunds: s("xero_refunds_code", "4300"), fees: s("xero_fees_code", "6040"),
    clearing: s("xero_clearing_code", "1310"), cash: s("xero_cash_code", "1310"), tax: s("xero_tax_rate", "Tax Exempt"),
  };
}

/**
 * Xero manual-journal import (Accounting > Manual journals > Import). One journal per day, lines balance to zero:
 * money in lands in the clearing accounts, sales are credited, refunds and Stripe fees are debited.
 */
export function xeroJournalCSV(rows: Record<string, unknown>[], codes: XeroCodes, gymName: string) {
  const head = ["*Narration", "*Date", "Description", "*AccountCode", "*TaxRate", "*Amount", "TrackingName1", "TrackingOption1", "TrackingName2", "TrackingOption2"];
  const out = [head.join(",")];
  const amt = (c: number) => (c / 100).toFixed(2);
  for (const r of rows) {
    const day = String(r.day).slice(0, 10);
    const [y, m, d] = day.split("-");
    const date = `${m}/${d}/${y}`;
    const stripe = Number(r.stripe ?? 0), other = Number(r.other ?? 0), refunds = Number(r.refunds ?? 0), fees = Number(r.fees ?? 0);
    const narration = `${gymName} payments ${date}`;
    const line = (desc: string, code: string, cents: number) => { if (cents) out.push([narration, date, desc, code, codes.tax, amt(cents), "", "", "", ""].map(csvEscape).join(",")); };
    // Stripe pays out net of refunds and fees; cash and checks are deposited whole.
    line("Card & bank payments (Stripe, after refunds and fees)", codes.clearing, stripe - refunds - fees);
    line("Cash, check and other payments", codes.cash, other);
    line("Membership and class sales", codes.sales, -(stripe + other));
    line("Refunds", codes.refunds, refunds);
    line("Stripe processing fees", codes.fees, fees);
  }
  return out.join("\r\n") + "\r\n";
}
