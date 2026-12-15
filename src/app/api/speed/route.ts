import { NextResponse } from "next/server";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { listConversations } from "@/lib/inbox";
import { getDeskStaff, boardLeads, getStages } from "@/lib/leads";
import { queryPeople } from "@/lib/people-query";

// Owner speed check: how long each database call behind the busiest staff screens takes, one by one
// and all at once. Shows timings only, no data.
export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = performance.now();
  const ctx = await requireContext(ADMIN);
  const tCtx = Math.round(performance.now() - t0);
  const supabase = await supabaseServer();
  const g = ctx.gymId;
  const d30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const probes: [string, () => PromiseLike<unknown>][] = [
    ["owner_metrics", () => supabase.rpc("owner_metrics", { p_gym: g })],
    ["dashboard_series", () => supabase.rpc("dashboard_series", { p_gym: g })],
    ["gym_setup_progress", () => supabase.rpc("gym_setup_progress", { p_gym: g })],
    ["gym_plan_usage", () => supabase.rpc("gym_plan_usage", { p_gym: g })],
    ["generate_sessions", () => supabase.rpc("generate_sessions", { p_gym: g })],
    ["platform_public", () => supabase.rpc("platform_public")],
    ["leads count", () => supabase.from("people").select("id", { count: "exact", head: true }).eq("gym_id", g).eq("status", "lead").is("archived_at", null)],
    ["at risk", () => supabase.from("people").select("id, first_name, last_name, phone, risk, last_visit_at, photo_url, status").eq("gym_id", g).in("risk", ["yellow", "red"]).in("status", ["active", "past_due", "trial"]).is("archived_at", null).order("last_visit_at", { ascending: true }).limit(8)],
    ["waivers", () => supabase.from("people_waiver_status").select("person_id, waiver_status, people!inner(status, archived_at, tags)").eq("gym_id", g).in("waiver_status", ["missing", "outdated"]).in("people.status", ["active", "trial", "past_due", "frozen"]).is("people.archived_at", null)],
    ["tasks", () => supabase.from("activities").select("id, body, due_at, person_id, people(first_name, last_name)").eq("gym_id", g).eq("kind", "task").is("done_at", null).lte("due_at", new Date(Date.now() + 86400000).toISOString()).order("due_at").limit(6)],
    ["visits 30d", () => supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("gym_id", g).gte("checked_in_at", d30)],
    ["unread count", () => supabase.from("conversations").select("id", { count: "exact", head: true }).eq("gym_id", g).gt("unread", 0)],
    ["past due", () => supabase.from("memberships").select("id", { count: "exact", head: true }).eq("gym_id", g).eq("status", "past_due")],
    ["conversations", () => listConversations(ctx, { filter: "open" })],
    ["desk staff", () => getDeskStaff(g)],
    ["lead board", () => boardLeads(ctx)],
    ["lead stages", () => getStages(g)],
    ["people list", () => queryPeople(supabase, g, {} as never, { from: 0, to: 49 })],
  ];
  const one: Record<string, number> = {};
  for (const [name, run] of probes) { const t = performance.now(); await run(); one[name] = Math.round(performance.now() - t); }
  const t1 = performance.now();
  await Promise.all(probes.filter(([n]) => n !== "generate_sessions").map(([, run]) => run()));
  const together = Math.round(performance.now() - t1);
  return NextResponse.json({ region: process.env.VERCEL_REGION ?? "local", context_ms: tCtx, one_by_one_ms: one, sum_ms: Object.values(one).reduce((a, b) => a + b, 0), all_at_once_ms: together },
    { headers: { "Cache-Control": "no-store" } });
}
