import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PeopleFilters = {
  q?: string;
  status?: string;   // comma list
  risk?: string;     // comma list
  tag?: string;
  waiver?: string;   // "needs"
  plan?: string;     // plan id
  sort?: string;     // name | last_visit | joined | created
  archived?: string; // "1"
  joined?: string;   // "month" = joined since the 1st of this month
  life?: string;     // lifecycle stage (onboarding, active, at_risk, frozen, cancelled, former)
  page?: string;
};

export const PAGE_SIZE = 50;

export async function queryPeople(supabase: SupabaseClient, gymId: string, f: PeopleFilters, opts: { all?: boolean } = {}) {
  let ids: string[] | null = null;
  if (f.waiver === "needs") {
    const { data } = await supabase.from("people_waiver_status").select("person_id").eq("gym_id", gymId).in("waiver_status", ["missing", "outdated"]);
    ids = (data ?? []).map((r) => r.person_id);
  }
  if (f.plan) {
    const { data } = await supabase.from("memberships").select("person_id").eq("gym_id", gymId).eq("plan_id", f.plan).in("status", ["active", "frozen", "past_due"]);
    const planIds = (data ?? []).map((r) => r.person_id);
    ids = ids ? ids.filter((i) => planIds.includes(i)) : planIds;
  }

  let q = supabase
    .from("people")
    .select("id, first_name, last_name, preferred_name, email, phone, status, risk, tags, last_visit_at, joined_on, photo_url, household_id, household_role, birthday, kilo_id, created_at, memberships!memberships_person_id_fkey(status, plans(name))", { count: "exact" })
    .eq("gym_id", gymId);

  q = f.archived === "1" ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  if (f.status) q = q.in("status", f.status.split(","));
  else if (!f.life?.includes("lead")) q = q.neq("status", "lead");
  if (f.risk) q = q.in("risk", f.risk.split(","));
  if (f.life) q = q.in("lifecycle", f.life.split(","));
  if (f.joined === "month") {
    const d = new Date(); d.setDate(1);
    q = q.gte("joined_on", d.toISOString().slice(0, 10));
  }
  if (f.tag) q = q.contains("tags", [f.tag]);
  if (ids) q = q.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  if (f.q?.trim()) {
    const s = f.q.trim().replace(/[%,()]/g, " ");
    const parts = s.split(/\s+/);
    if (parts.length > 1) q = q.ilike("first_name", `${parts[0]}%`).ilike("last_name", `${parts.slice(1).join(" ")}%`);
    else {
      const digits = s.replace(/\D/g, "");
      const ors = [`first_name.ilike.%${s}%`, `last_name.ilike.%${s}%`, `email.ilike.%${s}%`];
      if (digits.length >= 3) ors.push(`phone.ilike.%${digits}%`);
      q = q.or(ors.join(","));
    }
  }
  switch (f.sort) {
    case "last_visit": q = q.order("last_visit_at", { ascending: true, nullsFirst: true }); break;
    case "joined": q = q.order("joined_on", { ascending: false, nullsFirst: false }); break;
    case "created": q = q.order("created_at", { ascending: false }); break;
    default: q = q.order("last_name").order("first_name");
  }
  if (!opts.all) {
    const page = Math.max(1, Number(f.page || 1));
    q = q.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  }
  return q;
}

export function currentPlan(m: unknown) {
  const arr = (m as { status: string; plans: { name: string } | null }[]) ?? [];
  const live = arr.find((x) => ["active", "frozen", "past_due"].includes(x.status)) ?? arr[0];
  return live?.plans?.name ?? null;
}
