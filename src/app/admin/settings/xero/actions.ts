"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { xeroCodes } from "@/lib/reports";
import { disconnectXero, mappingProblems, refreshAccounts, syncGym, xeroStatus } from "@/lib/xero";

type R = { ok?: string; error?: string } | null;
const CODE_KEYS = ["xero_sales_code", "xero_store_code", "xero_refunds_code", "xero_fees_code", "xero_clearing_code", "xero_cash_code"] as const;

export async function saveXeroSettings(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const rules: Record<string, unknown> = { ...ctx.settings.rules };
  for (const k of CODE_KEYS) {
    const v = String(fd.get(k) ?? "").trim();
    if (!v) return { error: "Pick an account for every line." };
    rules[k] = v;
  }
  rules.xero_tax_rate = String(fd.get("xero_tax_rate") ?? "").trim() || "Tax Exempt";
  const from = String(fd.get("xero_sync_from") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { error: "Pick the first day to send." };
  const tz = ctx.settings.contact?.timezone || "America/Los_Angeles";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const earliest = new Date(`${today}T12:00:00Z`); earliest.setUTCFullYear(earliest.getUTCFullYear() - 1);
  if (from < earliest.toISOString().slice(0, 10)) return { error: "The first day can be up to one year back." };
  if (from > today) return { error: "The first day can't be in the future." };
  rules.xero_sync_from = from;
  rules.xero_post_status = fd.get("xero_post_status") === "POSTED" ? "POSTED" : "DRAFT";
  rules.xero_auto_sync = fd.get("xero_auto_sync") === "on";
  const status = await xeroStatus(ctx.gymId);
  const problems = mappingProblems(xeroCodes(rules), status?.accounts ?? []);
  if (problems.length) return { error: problems.join(" ") };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("gym_settings").update({ rules }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout");
  return { ok: "Saved" };
}

export async function syncNow(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  try {
    const r = await syncGym(ctx.gymId, { manual: true });
    revalidatePath("/admin/settings/xero");
    return r.ok ? { ok: r.message } : { error: r.message };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't reach Xero." };
  }
}

export async function reloadAccounts(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  try {
    const a = await refreshAccounts(ctx.gymId);
    revalidatePath("/admin/settings/xero");
    return { ok: `Loaded ${a.length} accounts from Xero.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't reach Xero." };
  }
}

export async function disconnect(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (ctx.role !== "owner") return { error: "Only the owner can disconnect Xero." };
  await disconnectXero(ctx.gymId);
  revalidatePath("/admin/settings/xero");
  return { ok: "Xero is disconnected. Nothing more will be sent." };
}
