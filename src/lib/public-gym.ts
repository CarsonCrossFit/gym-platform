import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";

export type PubSession = { id: string; name: string; program: string; day: string; starts_at: string; ends_at: string; room: string | null; coach: string | null; spots_left: number; ages: string | null };
export type PubSchedule = { gym: { name: string; slug: string; accent: string | null; logo: string | null; tz: string }; from: string; days: number; sessions: PubSession[] };
export type PubPlan = { name: string; kind: string; price_cents: number; interval: string | null; sessions_per_week: number | null; pack_size: number | null; description: string | null; signup_fee_cents: number | null; contract_months: number | null; programs: string[] | null };
export type PubOffer = { gym: { name: string; slug: string; accent: string | null; logo: string | null; phone: string | null; address: string | null; city: string | null }; programs: { key: string; name: string; enabled?: boolean; coming_soon?: boolean; description?: string; blurb?: string | null }[]; plans: PubPlan[] };

// These read only what a gym already shows the public (class times, prices on plans marked "show online").
export const publicSchedule = cache(async (slug: string, from: string | null, days: number) => {
  const { data } = await supabaseAdmin().rpc("public_schedule", { p_slug: slug, p_from: from, p_days: days });
  return (data as PubSchedule | null) ?? null;
});
export const publicOffer = cache(async (slug: string) => {
  const { data } = await supabaseAdmin().rpc("public_offer", { p_slug: slug });
  return (data as PubOffer | null) ?? null;
});

export function planPrice(p: PubPlan) {
  const $ = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
  const per = p.interval === "month" ? "/mo" : p.interval === "week" ? "/wk" : p.interval === "year" ? "/yr" : "";
  return `${$(p.price_cents)}${per}`;
}
