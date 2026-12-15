import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Badge } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { getStages } from "@/lib/leads";
import type { Step } from "@/lib/comms-text";
import { fmtDateTime } from "@/lib/utils";
import { AutomationBuilder } from "./builder";

export const metadata = { title: "Automation" };

export default async function AutomationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(ADMIN);
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: a } = await supabase.from("automations").select("*").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!a) notFound();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const [stages, { data: runs }, { data: tagRows }] = await Promise.all([
    getStages(ctx.gymId),
    supabase.from("automation_runs").select("id, status, step, next_at, started_at, finished_at, is_test, log, people(id, first_name, last_name)")
      .eq("automation_id", id).order("started_at", { ascending: false }).limit(25),
    supabase.from("people").select("tags").eq("gym_id", ctx.gymId).not("tags", "eq", "{}").limit(5000),
  ]);
  const tags = [...new Set((tagRows ?? []).flatMap((r) => r.tags as string[]))].sort();
  return (
    <div className="max-w-6xl space-y-4">
      <SetCrumb id={a.id} label={a.name} />
      <PageHeader title={a.name} subtitle={a.key ? "Pre-built automation. Edit anything, then test it before turning it on." : "Your automation"} />
      <AutomationBuilder id={a.id} enabled={a.enabled} prebuilt={!!a.key} me={ctx.personId}
        draft={{ name: a.name, description: a.description ?? "", trigger: a.trigger, trigger_config: a.trigger_config ?? {}, steps: (a.steps ?? []) as Step[], is_marketing: a.is_marketing }}
        stages={stages.map((s) => ({ key: s.key, name: s.name }))} tags={tags} />
      <Card>
        <CardHeader title="Recent runs" subtitle="Who it ran for and where they are now." />
        {!runs?.length ? <p className="px-5 pb-5 text-sm text-muted">Nobody yet.</p> : (
          <ul className="divide-y divide-line">
            {runs.map((r) => {
              const p = r.people as unknown as { id: string; first_name: string; last_name: string };
              const log = (r.log ?? []) as { did: string }[];
              return (
                <li key={r.id} className="px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Link href={`/admin/people/${p.id}?tab=messages`} className="font-medium hover:underline">{p.first_name} {p.last_name}</Link>
                  {r.is_test && <Badge tone="violet">Test</Badge>}
                  <Badge tone={r.status === "active" ? "blue" : r.status === "done" ? "green" : "gray"}>{r.status === "active" ? "In progress" : r.status === "done" ? "Finished" : r.status === "stopped" ? "Stopped" : "Failed"}</Badge>
                  <span className="text-xs text-muted flex-1 min-w-0 truncate">{log.at(-1)?.did ?? ""}</span>
                  <span className="text-xs text-muted">{r.status === "active" ? `Next step ${fmtDateTime(r.next_at, tz)}` : fmtDateTime(r.finished_at ?? r.started_at, tz)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
