"use server";
import { revalidatePath } from "next/cache";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";

export type AnnState = { error?: string; ok?: string } | null;
const refresh = () => { for (const p of ["/admin/workouts/announcements", "/coach/workouts/announcements", "/tv", "/app"]) revalidatePath(p); };
const ymd = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };

/** Create or update an announcement from the form. */
export async function saveAnnouncement(_: AnnState, fd: FormData): Promise<AnnState> {
  const ctx = await requireContext(STAFF);
  const title = String(fd.get("title") ?? "").trim();
  const body = String(fd.get("body") ?? "").trim();
  const starts = ymd(fd.get("starts_on"));
  const ends = ymd(fd.get("ends_on"));
  const showTv = fd.get("show_tv") === "on", showApp = fd.get("show_app") === "on";
  if (!title) return { error: "Give it a headline." };
  if (title.length > 120) return { error: "Keep the headline under 120 characters." };
  if (body.length > 1000) return { error: "Keep the details under 1,000 characters." };
  if (!starts) return { error: "Pick the first day to show it." };
  if (ends && ends < starts) return { error: "The last day is before the first day." };
  if (!showTv && !showApp) return { error: "Pick where to show it: the TV, the member app, or both." };
  const row = { gym_id: ctx.gymId, title, body, starts_on: starts, ends_on: ends, show_tv: showTv, show_app: showApp, created_by: ctx.userId };
  const id = String(fd.get("id") ?? "");
  const supabase = await supabaseServer();
  const { error } = id
    ? await supabase.from("announcements").update(row).eq("id", id)
    : await supabase.from("announcements").insert({ ...row, is_visible: true });
  if (error) return { error: error.message };
  refresh();
  return { ok: id ? "Announcement updated." : "Announcement posted." };
}

export async function setAnnouncementVisible(id: string, visible: boolean): Promise<AnnState> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("announcements").update({ is_visible: visible }).eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: visible ? "Showing again." : "Hidden." };
}

export async function deleteAnnouncement(id: string): Promise<AnnState> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("announcements").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Deleted." };
}
