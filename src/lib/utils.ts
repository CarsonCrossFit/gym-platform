import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const TZ_DEFAULT = "America/Los_Angeles";

function yearIn(d: Date, tz: string) {
  return Number(d.toLocaleDateString("en-US", { year: "numeric", timeZone: tz }));
}

/** "Thu, Dec 10" (the year is added when it isn't this year: "Mon, Jan 4, 2027"). */
export function fmtDate(d: string | Date | null | undefined, tz = TZ_DEFAULT) {
  if (!d) return "—";
  const date = typeof d === "string" && d.length === 10 ? new Date(d + "T12:00:00Z") : new Date(d);
  if (isNaN(date.getTime())) return "—";
  const withYear = yearIn(date, tz) !== yearIn(new Date(), tz);
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: tz });
}

/** Older saved notes say "Last day 2027-01-09"; show those dates the normal way. */
export function plainDates(text: string | null | undefined, tz = TZ_DEFAULT) {
  return (text ?? "").replace(/\b(\d{4}-\d{2}-\d{2})(T[\d:.]+Z?)?\b/g, (_, ymd: string, t?: string) => (t ? fmtDateTime(ymd + t, tz) : fmtDate(ymd, tz)));
}

/** "Thu, Dec 10, 6:00 PM" (year added when it isn't this year). */
export function fmtDateTime(d: string | Date | null | undefined, tz = TZ_DEFAULT) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return "—";
  return `${fmtDate(date, tz)}, ${fmtTime(date, tz)}`;
}

/** "6:00 PM" */
export function fmtTime(d: string | Date | null | undefined, tz = TZ_DEFAULT) {
  if (!d) return "—";
  return new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
}

export function daysAgo(d: string | Date | null | undefined) {
  if (!d) return null;
  return Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
}

export function relDays(d: string | Date | null | undefined) {
  const n = daysAgo(d);
  if (n === null) return "Never";
  if (n <= 0) return "Today";
  if (n === 1) return "Yesterday";
  return `${n} days ago`;
}

export function ageFrom(birthday: string | null | undefined) {
  if (!birthday) return null;
  const b = new Date(birthday + "T12:00:00Z");
  const now = new Date();
  let a = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

export function fullName(p: { first_name?: string | null; last_name?: string | null; preferred_name?: string | null }) {
  return [p.preferred_name || p.first_name, p.last_name].filter(Boolean).join(" ");
}

export function initials(p: { first_name?: string | null; last_name?: string | null }) {
  return ((p.first_name?.[0] ?? "") + (p.last_name?.[0] ?? "")).toUpperCase() || "?";
}

export function money(cents: number | null | undefined) {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export function normPhone(p: string | null | undefined) {
  if (!p) return null;
  const d = p.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return d.slice(1);
  return d.length >= 10 ? d.slice(-10) : d || null;
}

export function prettyPhone(p: string | null | undefined) {
  const d = normPhone(p);
  if (!d || d.length !== 10) return p ?? "";
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Pick black or white text for a given background color (WCAG contrast). */
export function readableOn(hex: string) {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (1.05) / (L + 0.05) > (L + 0.05) / 0.05 ? "#ffffff" : "#0b0b0c";
}

export function csvEscape(v: unknown) {
  if (v == null) return "";
  const s = Array.isArray(v) ? v.join("; ") : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(rows: Record<string, unknown>[], cols?: string[]) {
  if (!rows.length) return "";
  const keys = cols ?? Object.keys(rows[0]);
  return [keys.join(","), ...rows.map((r) => keys.map((k) => csvEscape(r[k])).join(","))].join("\n");
}

/** Money without ".00" for whole dollars ($159, $12.50). For prices on cards. */
export function dollars(cents: number | null | undefined) {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });
}
