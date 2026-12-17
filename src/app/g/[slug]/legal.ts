import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";
import { publicOffer } from "@/lib/public-gym";

/** What a gym's own privacy policy and text terms need: its public page data plus how to reach it. */
export const gymLegal = cache(async (slug: string) => {
  const o = await publicOffer(slug);
  if (!o) return null;
  const { data } = await supabaseAdmin().from("gyms").select("id, gym_settings(contact)").eq("slug", slug).maybeSingle();
  const st = (Array.isArray(data?.gym_settings) ? data?.gym_settings[0] : data?.gym_settings) as { contact?: Record<string, string> } | null | undefined;
  const c = st?.contact ?? {};
  const where = [c.address ?? o.gym.address, c.city ?? o.gym.city, [c.state, c.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return { o, name: o.gym.name, email: c.email || null, phone: c.phone || o.gym.phone || null, where: where || null, website: c.website || null };
});

export const UPDATED = "December 16, 2026";
