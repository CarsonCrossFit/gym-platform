import "server-only";
import { supabaseServer } from "./supabase/server";
import type { GymContext } from "./context";

/** The signed-in member plus everyone they can act for (their kids), with waiver status. */
export async function myFamily(ctx: GymContext) {
  const supabase = await supabaseServer();
  if (!ctx.personId) return { me: null, family: [] as Fam[] };
  const { data: me } = await supabase.from("people").select("*").eq("id", ctx.personId).single();
  const ids = me?.household_id && me.household_role === "adult"
    ? ((await supabase.from("people").select("id").eq("household_id", me.household_id).is("archived_at", null)).data ?? []).map((r) => r.id)
    : [ctx.personId];
  const [{ data: people }, { data: ws }] = await Promise.all([
    supabase.from("people").select("id, first_name, last_name, birthday, household_role, status").in("id", ids),
    supabase.from("people_waiver_status").select("person_id, waiver_status").in("person_id", ids),
  ]);
  const wmap = new Map((ws ?? []).map((w) => [w.person_id, w.waiver_status as string]));
  const family: Fam[] = (people ?? []).map((p) => ({ ...p, waiver: wmap.get(p.id) ?? "missing", isMe: p.id === ctx.personId }))
    .sort((a, b) => (a.isMe ? -1 : b.isMe ? 1 : a.first_name.localeCompare(b.first_name)));
  return { me, family };
}
export type Fam = { id: string; first_name: string; last_name: string; birthday: string | null; household_role: string; status: string; waiver: string; isMe: boolean };
