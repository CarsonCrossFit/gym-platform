"use server";
import { revalidatePath } from "next/cache";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";
import { testsFor } from "@/lib/youth";

export type R = { error?: string; ok?: string };

/** Staff: save one test day for an athlete (results keyed by test). Re-saving the same day updates it. */
export async function saveAthleteTest(personId: string, _: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const day = String(fd.get("tested_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Pick the test day." };
  const results: Record<string, number> = {};
  for (const t of testsFor(ctx.settings.rules)) {
    const raw = String(fd.get(t.key) ?? "").trim();
    if (!raw) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 1000) return { error: `${t.label}: enter a number.` };
    results[t.key] = n;
  }
  if (!Object.keys(results).length) return { error: "Enter at least one result." };
  const { error } = await supabase.from("athlete_tests").upsert({
    gym_id: ctx.gymId, person_id: personId, tested_on: day, block: String(fd.get("block") ?? "").trim() || null,
    results, notes: String(fd.get("notes") ?? "").trim() || null, entered_by: ctx.userId,
  }, { onConflict: "person_id,tested_on" });
  if (error) return { error: error.message };
  revalidatePath(`/admin/people/${personId}`); revalidatePath("/coach/tests"); revalidatePath("/app/progress");
  return { ok: "Saved." };
}

export async function deleteAthleteTest(id: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("athlete_tests").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/coach/tests");
  return { ok: "Deleted." };
}

/** Staff or the parent: the shareable report link (reset = make a new link; the old one stops working). */
export async function reportLink(personId: string, reset = false): Promise<R & { url?: string }> {
  await requireContext();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("athlete_report_link", { p_person: personId, p_reset: reset });
  if (error) return { error: error.message === "Not allowed" ? "You can't share this report." : error.message };
  return { ok: reset ? "New link made. The old one no longer works." : "Link ready.", url: `${siteUrl()}/r/${data}` };
}
