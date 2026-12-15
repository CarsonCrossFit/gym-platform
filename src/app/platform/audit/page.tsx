import Link from "@/components/link";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";
import { ShowMore } from "@/components/show-more";

export const dynamic = "force-dynamic";

export default async function PlatformAudit() {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("platform_audit").select("id, at, actor_email, action, detail, gym_id, gyms(name)").order("at", { ascending: false }).limit(200);
  return (
    <div className="space-y-4">
      <PageHeader title="Activity log" subtitle="Every plan change, trial extension, support visit and settings change, newest first." />
      <Card className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="audit-table">
          <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="px-4 py-3">When</th><th className="px-4 py-3">Who</th><th className="px-4 py-3">What</th><th className="px-4 py-3">Gym</th></tr></thead>
          <ShowMore as="tbody" className="divide-y divide-line" first={15} step={25} noun="entries">
            {(data ?? []).map((r) => {
              const gym = (r.gyms as unknown as { name: string } | null)?.name;
              const d = r.detail as Record<string, unknown>;
              return (
                <tr key={r.id} data-action={r.action}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted">{fmtDateTime(r.at)}</td>
                  <td className="px-4 py-2.5">{r.actor_email ?? "System"}</td>
                  <td className="px-4 py-2.5">{r.action.replaceAll("_", " ")}{d?.to ? ` → ${String(d.to)}` : ""}{d?.days ? ` (${String(d.days)} days)` : ""}{d?.feature ? ` (${String(d.feature)}: ${String(d.value)})` : ""}</td>
                  <td className="px-4 py-2.5">{r.gym_id ? <Link href={`/platform/gyms/${r.gym_id}`} className="hover:underline">{gym ?? "Gym"}</Link> : "—"}</td>
                </tr>
              );
            })}
            {!data?.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-muted">Nothing yet.</td></tr>}
          </ShowMore>
        </table>
      </Card>
    </div>
  );
}
