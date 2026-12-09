import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { Brand } from "@/lib/types";
import { localDate } from "@/lib/time";

/** Public info for a campaign landing page. Service role, so only safe fields leave this file. */
export const landingData = cache(async (gymSlug: string, pageSlug: string, preview = false) => {
  const admin = supabaseAdmin();
  const { data: gym } = await admin.from("gyms").select("id, slug, name").eq("slug", gymSlug).maybeSingle();
  if (!gym) return null;
  const { data: page } = await admin.from("landing_pages")
    .select("id, slug, title, headline, subhead, bullets, details, image_url, cta_label, success_message, ask_phone, is_active, event_id")
    .eq("gym_id", gym.id).eq("slug", pageSlug.toLowerCase()).maybeSingle();
  if (!page || (!page.is_active && !preview)) return null;
  const { data: s } = await admin.from("gym_settings").select("brand, contact").eq("gym_id", gym.id).single();
  const contact = (s?.contact ?? {}) as Record<string, string>;
  const tz = contact.timezone || "America/Los_Angeles";
  const brand = (s?.brand ?? {}) as Brand;
  let event: { id: string; name: string; starts_on: string; ends_on: string; spotsLeft: number | null; closed: boolean } | null = null;
  if (page.event_id) {
    const { data: e } = await admin.from("events").select("id, name, starts_on, ends_on, capacity, is_active").eq("id", page.event_id).single();
    if (e) {
      const { count } = await admin.from("event_guests").select("id", { count: "exact", head: true }).eq("event_id", e.id);
      const spotsLeft = e.capacity ? Math.max(0, e.capacity - (count ?? 0)) : null;
      event = { id: e.id, name: e.name, starts_on: e.starts_on, ends_on: e.ends_on, spotsLeft, closed: !e.is_active || e.ends_on < localDate(new Date(), tz) || spotsLeft === 0 };
    }
  }
  return {
    gym, page, event, tz, brand, name: brand.name || gym.name,
    address: [contact.address, contact.city].filter(Boolean).join(", "),
    phone: contact.phone ?? "",
  };
});
