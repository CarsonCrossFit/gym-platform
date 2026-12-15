import Link from "@/components/link";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Badge, PageHeader, Tabs, ButtonLink } from "@/components/ui";
import { money, relDays, cn } from "@/lib/utils";
import { gymHealth, type PlatformGym } from "@/lib/platform-health";
import { STATUS_LABEL } from "@/lib/plan";

export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "trial", label: "Trials" },
  { key: "active", label: "Paying" },
  { key: "past_due", label: "Payment problems" },
  { key: "cancelled", label: "Cancelled" },
];

const inFilter = (s: string, f: string) => f === "all" || (f === "past_due" ? s === "past_due" || s === "read_only" : s === f);

export default async function PlatformGyms({ searchParams }: { searchParams: Promise<{ status?: string; tab?: string; q?: string; deleted?: string; people?: string }> }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const [{ data }, { data: asks }] = await Promise.all([
    supabase.rpc("platform_gyms"),
    supabase.from("gym_accounts").select("gym_id").not("delete_requested_at", "is", null),
  ]);
  const askedDelete = new Set((asks ?? []).map((a) => a.gym_id));
  const all = (data ?? []) as PlatformGym[];
  const status = sp.tab ?? sp.status ?? "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = all
    .filter((g) => inFilter(g.status, status))
    .filter((g) => !q || g.name.toLowerCase().includes(q) || (g.owner_email ?? "").toLowerCase().includes(q) || g.slug.includes(q));
  const count = (k: string) => all.filter((g) => inFilter(g.status, k)).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Gyms" subtitle={`${all.length} gym${all.length === 1 ? "" : "s"} on the platform.`} actions={<ButtonLink href="/start" data-testid="add-gym">Add a gym</ButtonLink>} />
      {sp.deleted && <p className="rounded-xl bg-emerald-50 text-emerald-800 px-4 py-3 text-sm" role="status" data-testid="gym-deleted">Deleted {sp.deleted} and all its data{sp.people ? ` (${sp.people} people)` : ""}.</p>}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <Tabs base="/platform/gyms" active={status} tabs={FILTERS.map((f) => ({ ...f, count: count(f.key) }))} />
        <form className="flex gap-2"><input type="hidden" name="tab" value={status} /><input name="q" type="search" enterKeyHint="search" defaultValue={sp.q ?? ""} placeholder="Search gym or owner email" className="h-10 rounded-lg border border-line bg-surface px-3 text-sm w-64" aria-label="Search gyms" /></form>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="gyms-table">
          <thead className="text-left text-xs text-muted">
            <tr className="border-b border-line">
              <th className="px-4 py-3">Gym</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Members</th><th className="px-4 py-3">Setup</th>
              <th className="px-4 py-3">Health</th><th className="px-4 py-3">Staff last in</th><th className="px-4 py-3 text-right">Pays / mo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((g) => {
              const h = gymHealth(g);
              return (
                <tr key={g.id} className="hover:bg-bg" data-gym={g.slug} data-status={g.status}>
                  <td className="px-4 py-3"><Link href={`/platform/gyms/${g.id}`} className="font-semibold hover:underline">{g.name}</Link><p className="text-xs text-muted">{g.owner_email ?? "No owner email"}</p>{askedDelete.has(g.id) && <Badge tone="red">Asked to delete</Badge>}</td>
                  <td className="px-4 py-3"><p>{g.plan_name}</p><Badge tone={g.status === "active" || g.status === "comped" ? "green" : g.status === "trial" ? "blue" : "red"}>{STATUS_LABEL[g.status]}</Badge></td>
                  <td className="px-4 py-3 tabular-nums">{g.active_members}{g.member_limit && g.status !== "comped" ? <span className="text-muted"> / {g.member_limit}</span> : null}</td>
                  <td className="px-4 py-3 tabular-nums">{g.setup_done}/{g.setup_total}</td>
                  <td className="px-4 py-3" title={h.reasons.join("\n") || "All good"}><span className={cn("inline-flex items-center gap-1.5 font-medium", h.label === "Healthy" ? "text-emerald-700" : h.label === "Watch" ? "text-amber-700" : "text-red-700")}><span className={cn("h-2 w-2 rounded-full", h.label === "Healthy" ? "bg-emerald-500" : h.label === "Watch" ? "bg-amber-500" : "bg-red-500")} />{h.label}</span></td>
                  <td className="px-4 py-3 text-muted">{relDays(g.last_staff_login)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{g.mrr_cents ? money(g.mrr_cents) : "—"}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={7} className="px-4 py-8 text-center text-muted">No gyms match.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
