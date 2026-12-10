import { hostingConnected, refreshDomain } from "@/lib/domains";
import { NextResponse } from "next/server";
import { runDailyBilling, chargeStoreTabs } from "@/lib/billing";
import { supabaseAdmin } from "@/lib/supabase/server";
import { deliverPending } from "@/lib/notify";
import { crmTick } from "@/lib/crm";
import { syncAllXero } from "@/lib/xero";
import { runJob } from "@/lib/monitor";
import { switchReminders } from "@/lib/billing-switch";
import { weeklyHealth } from "@/lib/health";
import { softwareDaily } from "@/lib/software-billing";

export const maxDuration = 300;

// Vercel Cron calls this once a day (see vercel.json). Protected by CRON_SECRET.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  const out = await runJob("daily", daily);
  return NextResponse.json({ ok: !("error" in (out as object)), ...(out as object) });
}

async function daily() {
  const billing = await runDailyBilling();
  const admin = supabaseAdmin();
  const { data: gyms } = await admin.from("gyms").select("id, gym_settings(contact, rules)");
  let tabs = 0;
  for (const g of gyms ?? []) {
    await admin.rpc("generate_sessions", { p_gym: g.id });
    await admin.rpc("refresh_member_stats", { p_gym: g.id });   // also marks no-shows
    // Store tabs (drinks/snacks "on my account") are billed on the 1st for everything up to the end of last month.
    const st = (g.gym_settings as unknown as { contact: { timezone?: string } | null; rules: Record<string, unknown> | null } | null);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: st?.contact?.timezone || "America/Los_Angeles" });
    if (today.endsWith("-01") && st?.rules?.store_tab_enabled !== false) {
      const last = new Date(`${today}T12:00:00Z`); last.setUTCDate(0);
      const { data } = await admin.rpc("bill_store_tabs", { p_gym: g.id, p_through: last.toISOString().slice(0, 10) });
      tabs += Number(data) || 0;
    }
  }
  const storeTabs = await chargeStoreTabs();
  const crm = await crmTick();
  const notified = await deliverPending();
  // Yesterday's money to Xero (and any recent day that changed since it was sent).
  const xero = await syncAllXero().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Moving from Kilo: "add your card" reminders, then the Monday health email.
  const switching = await switchReminders();
  const health = await weeklyHealth();
  // Gyms paying for the software: trial reminders, ended trials, bills unpaid past the grace period.
  const software = await softwareDaily().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Gyms' own domains that aren't connected yet: check again (connected ones stay as they are).
  const domains = await recheckDomains().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  return { billing, crm, notified, tabs, storeTabs, xero, switching, health, software, domains };
}

async function recheckDomains() {
  if (!hostingConnected()) return { skipped: "hosting not connected" };
  const { data } = await supabaseAdmin().from("gym_domains").select("id").neq("status", "active").gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString());
  let active = 0;
  for (const d of data ?? []) if ((await refreshDomain(d.id)) === "active") active++;
  return { checked: data?.length ?? 0, active };
}
