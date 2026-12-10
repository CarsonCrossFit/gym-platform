import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";
import { ImportWizard } from "./wizard";
export const metadata = { title: "Import" };
const KIND_LABEL: Record<string, string> = { members: "Members", memberships: "Memberships", attendance: "Attendance", leads: "Leads", prs: "PR history", results: "Results history" };

export default async function Page() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: jobs } = await supabase.from("import_jobs").select("*").eq("gym_id", ctx.gymId).order("created_at", { ascending: false }).limit(10);
  return (
    <div className="space-y-6">
      <ImportWizard gymId={ctx.gymId} />
      <Card>
        <CardHeader title="Past imports" subtitle="Running the same file again updates people instead of duplicating them." />
        {!jobs?.length ? <p className="px-5 pb-5 text-sm text-muted">Nothing imported yet.</p> : (
          <ul className="divide-y divide-line">
            {jobs.map((j) => (
              <li key={j.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><span className="font-medium">{KIND_LABEL[j.kind] ?? j.kind}</span> · {j.file_name}</span>
                <span className="flex items-center gap-2 text-muted">
                  <Badge tone="green">{j.created_count} new</Badge><Badge tone="blue">{j.updated_count} updated</Badge>
                  {j.skipped_count > 0 && <Badge tone="yellow">{j.skipped_count} skipped</Badge>}
                  {fmtDateTime(j.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
