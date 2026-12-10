// Announcements: short notes shown on the gym TV and at the top of the member app between two dates.
import { supabaseServer } from "@/lib/supabase/server";

export type Announcement = {
  id: string; title: string; body: string; starts_on: string; ends_on: string | null;
  show_tv: boolean; show_app: boolean; is_visible: boolean; created_at: string;
};

/** Announcements showing today (gym's local date) on the TV or in the app. */
export async function liveAnnouncements(gymId: string, today: string, where: "tv" | "app"): Promise<Announcement[]> {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("announcements").select("id, title, body, starts_on, ends_on, show_tv, show_app, is_visible, created_at")
    .eq("gym_id", gymId).eq("is_visible", true).eq(where === "tv" ? "show_tv" : "show_app", true)
    .lte("starts_on", today).or(`ends_on.is.null,ends_on.gte.${today}`)
    .order("starts_on", { ascending: false }).limit(6);
  return (data ?? []) as Announcement[];
}

export function annStatus(a: Announcement, today: string): { label: string; tone: "green" | "gray" | "blue" | "yellow" } {
  if (!a.is_visible) return { label: "Hidden", tone: "gray" };
  if (a.starts_on > today) return { label: "Scheduled", tone: "blue" };
  if (a.ends_on && a.ends_on < today) return { label: "Ended", tone: "gray" };
  return { label: "Showing now", tone: "green" };
}
