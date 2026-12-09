import { notFound } from "next/navigation";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { getStages } from "@/lib/leads";
import { LEAD_SOURCES } from "@/lib/crm-text";
import type { SegmentFilter } from "@/lib/comms-text";
import { SegmentEditor } from "./editor";

export const metadata = { title: "Segment" };

export default async function SegmentPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(ADMIN);
  const { id } = await params;
  const supabase = await supabaseServer();
  const isNew = id === "new";
  const { data: seg } = isNew ? { data: null } : await supabase.from("segments").select("id, name, filter").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!isNew && !seg) notFound();
  const [{ data: plans }, stages, { data: tagRows }] = await Promise.all([
    supabase.from("plans").select("id, name").eq("gym_id", ctx.gymId).eq("is_active", true).order("sort_order").order("name"),
    getStages(ctx.gymId),
    supabase.from("people").select("tags").eq("gym_id", ctx.gymId).not("tags", "eq", "{}").limit(5000),
  ]);
  const tags = [...new Set((tagRows ?? []).flatMap((r) => r.tags as string[]))].sort();
  return (
    <div className="max-w-5xl">
      {seg && <SetCrumb id={seg.id} label={seg.name} />}
      <PageHeader title={seg ? seg.name : "New segment"} subtitle="Pick who's in it. The count updates as you go." />
      <SegmentEditor id={seg?.id ?? null} name={seg?.name ?? ""} filter={(seg?.filter ?? { status: ["active"] }) as SegmentFilter}
        plans={plans ?? []} stages={stages.map((s) => ({ key: s.key, name: s.name }))} sources={[...LEAD_SOURCES]} tags={tags}
        programs={(ctx.settings.programs ?? []).filter((p) => p.enabled).map((p) => ({ key: p.key, name: p.name }))} />
    </div>
  );
}
