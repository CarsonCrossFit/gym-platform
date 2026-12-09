import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { GymContext } from "@/lib/context";
import { REPORTS, canSee, rangeFrom, type ReportResult } from "@/lib/reports";
import { localDate } from "@/lib/time";

export type ReportQuery = { preset?: string; from?: string; to?: string; [k: string]: string | undefined };

/** Runs one report for the signed-in staff member. Permissions are checked again in the database. */
export async function loadReport(ctx: GymContext, key: string, sp: ReportQuery) {
  const def = REPORTS.find((r) => r.key === key);
  if (!def || !canSee(def, ctx.role)) return { def: null } as const;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const fallback = ["retention", "churn"].includes(key) ? "12m" : key === "accounting" ? "mtd" : "30d";
  const range = rangeFrom(sp, today, fallback);
  const filters: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k.startsWith("f_") && v) filters[k.slice(2)] = v;
  if (def.soon) return { def, range, today, filters, result: null, error: null } as const;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("report", { p_gym: ctx.gymId, p_key: key, p_from: range.from, p_to: range.to, p_filters: filters });
  return { def, range, today, filters, result: (data ?? null) as ReportResult | null, error: error?.message ?? null } as const;
}
