import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { Brand } from "@/lib/types";
import { addDays, localDate } from "@/lib/time";

export type IntroSlot = { at: string; resource: string };
export type IntroDay = { ymd: string; slots: IntroSlot[] };

/** Public info for the intro page. Service role, so only safe fields leave this file. */
export const introData = cache(async (slug: string) => {
  const admin = supabaseAdmin();
  const { data: gym } = await admin.from("gyms").select("id, slug, name").eq("slug", slug).maybeSingle();
  if (!gym) return null;
  const { data: s } = await admin.from("gym_settings").select("brand, contact, programs").eq("gym_id", gym.id).single();
  const contact = (s?.contact ?? {}) as Record<string, string>;
  const tz = contact.timezone || "America/Los_Angeles";
  const brand = (s?.brand ?? {}) as Brand;
  const programs = ((s?.programs ?? []) as { key: string; name: string; enabled: boolean; coming_soon?: boolean }[]);
  const { data: res } = await admin.from("resources").select("id, name, description, slot_minutes").eq("gym_id", gym.id).eq("kind", "intro").eq("is_active", true).order("sort_order");
  const today = localDate(new Date(), tz);
  const days: IntroDay[] = [];
  if (res?.length) {
    for (let i = 0; i < 10; i++) {
      const ymd = addDays(today, i);
      const merged = new Map<string, string>();
      for (const r of res) {
        const { data: slots } = await admin.rpc("appointment_slots", { p_resource: r.id, p_day: ymd });
        for (const x of (slots ?? []) as { starts_at: string; available: boolean }[]) {
          if (x.available && !merged.has(x.starts_at)) merged.set(x.starts_at, r.id);
        }
      }
      const slots = [...merged.entries()].map(([at, resource]) => ({ at, resource })).sort((a, b) => a.at.localeCompare(b.at));
      if (slots.length) days.push({ ymd, slots });
    }
  }
  return {
    gym, tz, brand, name: brand.name || gym.name,
    address: [contact.address, contact.city].filter(Boolean).join(", "),
    phone: contact.phone ?? "",
    minutes: res?.[0]?.slot_minutes ?? 30,
    introBlurb: res?.[0]?.description ?? null,
    interests: programs.filter((p) => p.enabled && p.key !== "foundations" && p.key !== "open_gym" && p.key !== "recovery").map((p) => p.coming_soon ? `${p.name} (coming soon)` : p.name),
    days,
  };
});
