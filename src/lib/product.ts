import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";

export type ProductInfo = {
  name: string;
  /** The company named in the terms and privacy pages. */
  legalName: string;
  state: string;
  reviewed: boolean;
  updated: string;
  supportEmail: string | null;
  signupsOpen: boolean;
  trialDays: number;
  plans: { key: string; name: string; tagline: string; price_month_cents: number; price_year_cents: number; member_limit: number | null; staff_limit: number | null; features: string[] }[];
};

/** Name used until the platform owner picks one in Owner console > Settings. */
export const DEFAULT_PRODUCT_NAME = "Gym Platform";

export const getProduct = cache(async (): Promise<ProductInfo> => {
  const admin = supabaseAdmin();
  const [{ data: pub }, { data: plans }] = await Promise.all([
    admin.rpc("platform_public"),
    admin.from("platform_plans").select("key, name, tagline, price_month_cents, price_year_cents, member_limit, staff_limit, features").eq("is_public", true).order("sort"),
  ]);
  const p = (pub ?? {}) as Record<string, unknown>;
  const name = (p.product_name as string | null)?.trim() || DEFAULT_PRODUCT_NAME;
  return {
    name,
    legalName: (p.legal_name as string | null)?.trim() || `${name} (the company that runs this service)`,
    state: (p.legal_state as string | null) || "California",
    reviewed: p.legal_reviewed === true,
    updated: (p.legal_updated as string | null) ?? new Date().toISOString().slice(0, 10),
    supportEmail: (p.support_email as string | null) ?? null,
    signupsOpen: p.signups_open === true,
    trialDays: Number(p.trial_days ?? 14),
    plans: (plans ?? []) as ProductInfo["plans"],
  };
});

/** Hosts that show the product page at "/" (e.g. "usebarpath.com,www.usebarpath.com"). Everything else keeps "/" = sign in. */
export function isProductHost(host: string | null) {
  const list = (process.env.PRODUCT_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return !!host && list.includes(host.toLowerCase().split(":")[0]);
}
