import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { Brand } from "@/lib/types";

export type JoinPlan = {
  id: string; name: string; kind: string; price_cents: number; interval: string | null; description: string | null;
  signup_fee_cents: number; contract_months: number | null; sessions_per_week: number | null; pack_size: number | null; pack_expires_days: number | null;
};

/** Public gym info + online plans. Uses the service role, so only safe columns are selected. */
export const joinData = cache(async (slug: string) => {
  const admin = supabaseAdmin();
  const { data: gym } = await admin.from("gyms").select("id, slug, name").eq("slug", slug).maybeSingle();
  if (!gym) return null;
  const [{ data: s }, { data: plans }] = await Promise.all([
    admin.from("gym_settings").select("brand, contact").eq("gym_id", gym.id).single(),
    admin.from("plans").select("id, name, kind, price_cents, interval, description, signup_fee_cents, contract_months, sessions_per_week, pack_size, pack_expires_days")
      .eq("gym_id", gym.id).eq("visible_online", true).eq("is_active", true).order("sort_order").order("price_cents", { ascending: false }),
  ]);
  const brand = (s?.brand ?? {}) as Brand;
  // Memberships first (highest price first), then packs and drop-ins.
  const sorted = ((plans ?? []) as JoinPlan[]).sort((a, b) => Number(!a.interval || a.interval === "once") - Number(!b.interval || b.interval === "once"));
  return { gym, name: brand.name || gym.name, brand, contact: (s?.contact ?? {}) as Record<string, string>, plans: sorted };
});

export function planBlurb(p: JoinPlan) {
  if (p.kind === "per_week" && p.sessions_per_week) return `Up to ${p.sessions_per_week} classes a week`;
  if (p.kind === "pack" && p.pack_size) return `${p.pack_size} classes${p.pack_expires_days ? `, use within ${p.pack_expires_days} days` : ""}`;
  if (p.kind === "drop_in") return "One class";
  if (p.kind === "recurring") return "Unlimited classes";
  return "";
}
