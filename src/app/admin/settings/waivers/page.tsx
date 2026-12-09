import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";
import { WaiverEditor } from "./waiver-editor";
export const metadata = { title: "Waiver" };

export default async function Page() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const [{ data: versions }, { data: status }] = await Promise.all([
    supabase.from("waiver_templates").select("id, version, title, body, is_current, created_at").eq("gym_id", ctx.gymId).order("version", { ascending: false }),
    supabase.from("people_waiver_status").select("waiver_status, people!inner(status, archived_at)").eq("gym_id", ctx.gymId).in("people.status", ["active", "trial", "past_due", "frozen"]).is("people.archived_at", null),
  ]);
  const current = versions?.find((v) => v.is_current);
  const counts = { current: 0, outdated: 0, missing: 0 } as Record<string, number>;
  (status ?? []).forEach((s) => (counts[s.waiver_status] = (counts[s.waiver_status] ?? 0) + 1));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4"><p className="text-xs text-muted uppercase tracking-wide">Signed current</p><p className="text-2xl font-bold">{counts.current}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted uppercase tracking-wide">Out of date</p><p className="text-2xl font-bold text-amber-700">{counts.outdated}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted uppercase tracking-wide">Missing</p><p className="text-2xl font-bold text-red-600">{counts.missing}</p></Card>
      </div>
      <WaiverEditor title={current?.title ?? ""} body={current?.body ?? ""} version={current?.version ?? 0} />
      <Card>
        <CardHeader title="Version history" subtitle="Old versions and their signatures are kept forever." />
        <ul className="divide-y divide-line">
          {(versions ?? []).map((v) => (
            <li key={v.id} className="px-5 py-3 flex items-center justify-between text-sm">
              <span><span className="font-medium">Version {v.version}</span> · {v.title}</span>
              <span className="flex items-center gap-2 text-muted">{fmtDateTime(v.created_at)} {v.is_current && <Badge tone="green">Current</Badge>}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
