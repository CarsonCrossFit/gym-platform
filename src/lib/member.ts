import { cache } from "react";
import "server-only";
import { supabaseServer, supabaseAdmin } from "./supabase/server";
import type { GymContext } from "./context";

/** The signed-in member plus everyone they can act for (their kids), with waiver status. */
export const myFamily = cache(async (ctx: GymContext) => {
  const supabase = await supabaseServer();
  if (!ctx.personId) return { me: null, family: [] as Fam[] };
  // one trip for most members: their own row and waiver together; a parent's household needs one more
  const [{ data: me }, { data: myWaiver }] = await Promise.all([
    supabase.from("people").select("*").eq("id", ctx.personId).single(),
    supabase.from("people_waiver_status").select("person_id, waiver_status").eq("person_id", ctx.personId),
  ]);
  let people: { id: string; first_name: string; last_name: string; birthday: string | null; household_role: string; status: string }[] = me ? [me] : [];
  let ws = myWaiver ?? [];
  if (me?.household_id && me.household_role === "adult") {
    const { data: hh } = await supabase.from("people").select("id, first_name, last_name, birthday, household_role, status").eq("household_id", me.household_id).is("archived_at", null);
    const others = (hh ?? []).filter((p) => p.id !== me.id);
    if (others.length) {
      const { data: w2 } = await supabase.from("people_waiver_status").select("person_id, waiver_status").in("person_id", others.map((p) => p.id));
      people = [me, ...others]; ws = [...ws, ...(w2 ?? [])];
    }
  }
  const wmap = new Map(ws.map((w) => [w.person_id, w.waiver_status as string]));
  const family: Fam[] = people.map((p) => ({ id: p.id, first_name: p.first_name, last_name: p.last_name, birthday: p.birthday, household_role: p.household_role, status: p.status, waiver: wmap.get(p.id) ?? "missing", isMe: p.id === ctx.personId }))
    .sort((a, b) => (a.isMe ? -1 : b.isMe ? 1 : a.first_name.localeCompare(b.first_name)));
  return { me, family };
});
export type Fam = { id: string; first_name: string; last_name: string; birthday: string | null; household_role: string; status: string; waiver: string; isMe: boolean };

/** The plans behind a member's own memberships. Read with the server key: a plan the gym doesn't sell online is
 *  hidden from members by the database, but they still need to see the name and terms of the one they're on. */
export async function ownPlans<T extends { plan_id: string | null }>(gymId: string, memberships: T[], cols = "id, name, interval, kind, contract_months, price_cents") {
  const ids = [...new Set(memberships.map((m) => m.plan_id).filter(Boolean))] as string[];
  if (!ids.length) return new Map<string, PlanLite>();
  const { data } = await supabaseAdmin().from("plans").select(cols).eq("gym_id", gymId).in("id", ids);
  return new Map(((data ?? []) as unknown as PlanLite[]).map((p) => [p.id, p]));
}
export type PlanLite = { id: string; name: string; interval: string | null; kind: string; contract_months: number | null; price_cents: number | null };
