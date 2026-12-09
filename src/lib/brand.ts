import "server-only";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";
import type { Brand } from "./types";

export const PLATFORM_NAME = process.env.NEXT_PUBLIC_PLATFORM_NAME || "GymOS";

export const getPublicBrand = cache(async (slug?: string) => {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("public_brand", { p_slug: slug ?? null });
  return (data ?? null) as { slug: string; name: string; brand: Brand } | null;
});
