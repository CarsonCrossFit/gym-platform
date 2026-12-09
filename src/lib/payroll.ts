import { csvEscape } from "./reports";

export const WORK_TYPES = [
  { key: "class", label: "Coaching classes" },
  { key: "pt", label: "Personal training" },
  { key: "intro", label: "Intro sessions" },
  { key: "admin", label: "Admin / front desk" },
  { key: "management", label: "Management" },
  { key: "sales", label: "Sales" },
  { key: "other", label: "Other" },
] as const;
export const WORK_LABEL: Record<string, string> = Object.fromEntries(WORK_TYPES.map((w) => [w.key, w.label]));

export const UNITS = [
  { key: "per_class", label: "per class" },
  { key: "per_session", label: "per session" },
  { key: "per_hour", label: "per hour" },
  { key: "per_period", label: "flat per pay period" },
  { key: "per_sale", label: "per sale" },
] as const;
export const UNIT_LABEL: Record<string, string> = Object.fromEntries(UNITS.map((u) => [u.key, u.label]));

export const FREQUENCIES = [
  { key: "weekly", label: "Weekly" },
  { key: "biweekly", label: "Every two weeks" },
  { key: "semimonthly", label: "Twice a month (1st–15th, 16th–end)" },
  { key: "monthly", label: "Monthly" },
] as const;

export type PayLine = { work_type: string; unit: string | null; units: number; minutes: number; rate_cents: number | null; amount_cents: number | null };
export type PayStaff = { person_id: string; name: string; payroll_id: string | null; employment: string; lines: PayLine[]; minutes: number; amount_cents: number | null; missing_rate: boolean; pending: number };
export type PaySummary = {
  starts_on: string; ends_on: string; status: "open" | "approved" | "exported"; approved_at: string | null; exported_at: string | null;
  sees_all: boolean; staff: PayStaff[]; pending: number; total_cents: number | null; total_minutes: number | null;
};

export const hours = (min: number | null | undefined) => Math.round(((min ?? 0) / 60) * 100) / 100;
export const hoursLabel = (min: number | null | undefined) => {
  const m = Math.round(min ?? 0);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
};
export function lineQty(l: PayLine) {
  if (l.unit === "per_hour") return hoursLabel(l.minutes);
  if (l.unit === "per_period") return "flat";
  const n = Number(l.units);
  const word = l.work_type === "class" ? "class" : l.unit === "per_sale" ? "sale" : "session";
  return `${n} ${word}${n === 1 ? "" : word === "class" ? "es" : "s"}`;
}

const splitName = (n: string) => { const i = n.indexOf(" "); return i < 0 ? [n, ""] : [n.slice(0, i), n.slice(i + 1)]; };
const usd = (c: number | null | undefined) => ((c ?? 0) / 100).toFixed(2);

export const PAYROLL_FORMATS = [
  { key: "simple", label: "Spreadsheet (one row per pay line)" },
  { key: "gusto", label: "Gusto" },
  { key: "quickbooks", label: "QuickBooks Payroll" },
  { key: "adp", label: "ADP (Workforce Now / RUN)" },
] as const;

/**
 * Payroll file for the period. The app doesn't run payroll: this is the file you upload (or copy from)
 * in your payroll service. Hourly work goes in as hours; per-class, per-session and flat pay go in as amounts.
 */
export function payrollCSV(p: PaySummary, format: string, opts: { adpCompany?: string; adpEarnings?: string } = {}) {
  const rows: string[][] = [];
  const hourly = (s: PayStaff) => s.lines.filter((l) => l.unit === "per_hour");
  const other = (s: PayStaff) => s.lines.filter((l) => l.unit !== "per_hour");
  const sum = (ls: PayLine[], k: "minutes" | "amount_cents") => ls.reduce((a, l) => a + Number(l[k] ?? 0), 0);
  if (format === "gusto") {
    rows.push(["First name", "Last name", "Employee ID", "Pay period start", "Pay period end", "Regular hours", "Hourly pay ($)", "Per class / session / flat pay ($)", "Total ($)", "Type"]);
    for (const s of p.staff) {
      const [f, l] = splitName(s.name.replace(/ \(sample\)$/, ""));
      rows.push([f, l, s.payroll_id ?? "", p.starts_on, p.ends_on, String(hours(sum(hourly(s), "minutes"))), usd(sum(hourly(s), "amount_cents")),
        usd(sum(other(s), "amount_cents")), usd(s.amount_cents), s.employment === "1099" ? "Contractor" : "Employee"]);
    }
  } else if (format === "quickbooks") {
    rows.push(["Employee", "Employee ID", "Pay period start", "Pay period end", "Pay type", "Hours", "Rate ($)", "Amount ($)"]);
    for (const s of p.staff) for (const l of s.lines) {
      rows.push([s.name.replace(/ \(sample\)$/, ""), s.payroll_id ?? "", p.starts_on, p.ends_on, `${WORK_LABEL[l.work_type] ?? l.work_type} (${UNIT_LABEL[l.unit ?? ""] ?? "no rate"})`,
        l.unit === "per_hour" ? String(hours(l.minutes)) : "", usd(l.rate_cents), usd(l.amount_cents)]);
    }
  } else if (format === "adp") {
    // ADP's classic earnings import: one row per employee. Earnings 3 carries per-class and flat pay.
    const batch = `GYM${p.ends_on.replaceAll("-", "").slice(2)}`;
    rows.push(["Co Code", "Batch ID", "File #", "Reg Hours", "O/T Hours", "Earnings 3 Code", "Earnings 3 Amount"]);
    for (const s of p.staff) {
      const amt = sum(other(s), "amount_cents");
      rows.push([opts.adpCompany ?? "", batch, s.payroll_id ?? "", String(hours(sum(hourly(s), "minutes"))), "", amt ? (opts.adpEarnings || "C") : "", amt ? usd(amt) : ""]);
    }
  } else {
    rows.push(["Name", "Payroll ID", "Type", "Pay period start", "Pay period end", "Work", "Quantity", "Hours", "Rate ($)", "Rate unit", "Amount ($)"]);
    for (const s of p.staff) for (const l of s.lines) {
      rows.push([s.name, s.payroll_id ?? "", s.employment === "1099" ? "1099" : "W-2", p.starts_on, p.ends_on, WORK_LABEL[l.work_type] ?? l.work_type,
        l.unit === "per_hour" || l.unit === "per_period" ? "" : String(l.units), String(hours(l.minutes)), l.rate_cents == null ? "" : usd(l.rate_cents), UNIT_LABEL[l.unit ?? ""] ?? "no rate set", l.amount_cents == null ? "" : usd(l.amount_cents)]);
    }
  }
  return rows.map((r) => r.map((c) => csvEscape(c)).join(",")).join("\r\n") + "\r\n";
}
