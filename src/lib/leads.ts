import "server-only";
import { cache } from "react";
import { supabaseAdmin, supabaseServer } from "./supabase/server";
import type { GymContext } from "./context";

export type Stage = { key: string; name: string; kind: "open" | "won" | "lost"; sort_order: number };
export type StaffUser = { user_id: string; name: string; role: string };

export const getStages = cache(async (gymId: string) => {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pipeline_stages").select("key, name, kind, sort_order").eq("gym_id", gymId).eq("is_active", true).order("sort_order");
  return (data ?? []) as Stage[];
});

/** Front desk team who can own leads (owner, managers, front desk), with first names. */
export const getDeskStaff = cache(async (gymId: string) => {
  const { data } = await supabaseAdmin().from("gym_users").select("user_id, role, email, people(first_name, last_name)")
    .eq("gym_id", gymId).in("role", ["owner", "manager", "front_desk"]).order("created_at");
  return (data ?? []).map((u) => {
    const p = u.people as unknown as { first_name: string; last_name: string } | null;
    return { user_id: u.user_id, role: u.role, name: p ? `${p.first_name} ${p.last_name ?? ""}`.trim() : u.email ?? "Staff" } as StaffUser;
  });
});

export type LeadCard = {
  id: string; person_id: string; stage: string; source: string | null; interest: string | null; owner_user_id: string | null;
  stage_changed_at: string; next_follow_up: string | null; last_contact_at: string | null; created_at: string; lost_reason: string | null;
  first_name: string; last_name: string; phone: string | null; email: string | null; is_sample: boolean;
  intro_at: string | null; intro_status: string | null;
};

const COLS = "id, person_id, stage, source, interest, owner_user_id, stage_changed_at, next_follow_up, last_contact_at, created_at, lost_reason, is_sample, people!leads_person_id_fkey(first_name, last_name, phone, email, archived_at), appointments!leads_intro_appointment_id_fkey(starts_at, status)";

type Raw = Omit<LeadCard, "first_name" | "last_name" | "phone" | "email" | "intro_at" | "intro_status"> & {
  people: { first_name: string; last_name: string; phone: string | null; email: string | null; archived_at: string | null } | null;
  appointments: { starts_at: string; status: string } | null;
};
function flat(r: Raw): LeadCard | null {
  if (!r.people || r.people.archived_at) return null;
  const { people: p, appointments: a, ...rest } = r;
  return { ...rest, first_name: p.first_name, last_name: p.last_name, phone: p.phone, email: p.email, intro_at: a?.starts_at ?? null, intro_status: a?.status ?? null };
}

/** Open leads, plus won / lost in the last 30 days. */
export async function boardLeads(ctx: GymContext) {
  const supabase = await supabaseServer();
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data } = await supabase.from("leads").select(COLS).eq("gym_id", ctx.gymId)
    .or(`stage.not.in.(won,lost),stage_changed_at.gte.${since}`).order("stage_changed_at", { ascending: false }).limit(500);
  return ((data ?? []) as unknown as Raw[]).map(flat).filter(Boolean) as LeadCard[];
}

export async function listLeads(ctx: GymContext, f: { stage?: string; source?: string; owner?: string; q?: string; days?: number }) {
  const supabase = await supabaseServer();
  let q = supabase.from("leads").select(COLS).eq("gym_id", ctx.gymId).order("created_at", { ascending: false }).limit(300);
  if (f.stage) q = q.eq("stage", f.stage);
  if (f.source) q = q.eq("source", f.source);
  if (f.owner === "none") q = q.is("owner_user_id", null);
  else if (f.owner) q = q.eq("owner_user_id", f.owner);
  if (f.days) q = q.gte("created_at", new Date(Date.now() - f.days * 86400000).toISOString());
  const rows = ((await q).data ?? []) as unknown as Raw[];
  let out = rows.map(flat).filter(Boolean) as LeadCard[];
  if (f.q) {
    const t = f.q.toLowerCase(), d = f.q.replace(/\D/g, "");
    out = out.filter((l) => `${l.first_name} ${l.last_name}`.toLowerCase().includes(t) || (l.email ?? "").toLowerCase().includes(t) || (d.length >= 3 && (l.phone ?? "").replace(/\D/g, "").includes(d)));
  }
  return out;
}

export function daysSince(iso: string | null) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}
