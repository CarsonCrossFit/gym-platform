import Link from "@/components/link";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, PageHeader, Empty } from "@/components/ui";
import { StatCard } from "@/components/stat-card";
import { money, relDays } from "@/lib/utils";
import { needsAttention, type PlatformGym } from "@/lib/platform-health";
import { ChevronRight, Building2 } from "lucide-react";

export const dynamic = "force-dynamic";

type Metrics = { mrr_cents: number; gyms: number; paying: number; trials: number; trials_ending_7d: number; trials_with_card?: number; cancelling?: number; past_due: number; comped: number; new_30d: number; cancelled_30d: number; converted: number; signed_up: number };

export default async function PlatformHome() {
  const supabase = await supabaseServer();
  const [{ data: m }, { data: gymsRaw }, { data: pub }] = await Promise.all([
    supabase.rpc("platform_metrics"),
    supabase.rpc("platform_gyms"),
    supabase.rpc("platform_public"),
  ]);
  const metrics = (m ?? {}) as Metrics;
  const gyms = (gymsRaw ?? []) as PlatformGym[];
  const attention = needsAttention(gyms);
  const conv = metrics.signed_up ? Math.round((metrics.converted / metrics.signed_up) * 100) : null;
  const signupsOpen = (pub as { signups_open?: boolean } | null)?.signups_open;

  return (
    <div className="space-y-6">
      <PageHeader title="Your gym software business" subtitle="Every gym using the app, what they pay, and who needs a hand." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="platform-metrics">
        <StatCard label="Monthly recurring revenue" value={money(metrics.mrr_cents ?? 0)} hint={`${metrics.paying ?? 0} paying gym${metrics.paying === 1 ? "" : "s"}`} href="/platform/gyms?status=active" cta="See paying gyms" />
        <StatCard label="Free trials" value={metrics.trials ?? 0} hint={`${metrics.trials_with_card ?? 0} with a card · ${metrics.trials_ending_7d ?? 0} end in the next 7 days`} href="/platform/gyms?status=trial" cta="See trials" />
        <StatCard label="Payment problems" value={metrics.past_due ?? 0} tone={(metrics.past_due ?? 0) > 0 ? "down" : undefined} hint={(metrics.past_due ?? 0) > 0 ? "Failed or paused" : "None"} href="/platform/gyms?status=past_due" cta="See them" />
        <StatCard label="Trial to paid" value={conv === null ? "—" : `${conv}%`} hint={`${metrics.new_30d ?? 0} new in 30 days · ${metrics.cancelled_30d ?? 0} cancelled`} href="/platform/gyms" cta="See all gyms" />
      </div>

      {!signupsOpen && (
        <Card className="p-4 text-sm flex flex-wrap items-center gap-3 justify-between" data-testid="signups-closed">
          <span><b>Sign-ups are closed.</b> New gyms can&apos;t start a trial on their own yet. You can still add one yourself.</span>
          <Link href="/platform/settings" className="font-semibold text-brand-strong underline">Open sign-ups</Link>
        </Card>
      )}

      <Card>
        <CardHeader title="Needs attention" subtitle="Failed payments, trials ending, and gyms that have gone quiet." />
        {attention.length ? (
          <ul className="divide-y divide-line" data-testid="attention">
            {attention.map(({ gym, why }) => (
              <li key={gym.id}>
                <Link href={`/platform/gyms/${gym.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-bg">
                  <span className="flex-1 min-w-0"><b>{gym.name}</b> <span className="text-sm text-muted">· {gym.plan_name}</span></span>
                  <span className="text-sm">{why}</span>
                  <ChevronRight size={16} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <Empty icon={<Building2 size={22} />} title="Nothing needs you right now" body="Gyms show up here when a payment fails, a trial is about to end, or they stop using the app." />}
      </Card>

      <Card>
        <CardHeader title="Newest gyms" action={<Link href="/platform/gyms" className="text-sm font-medium text-brand-strong">All gyms</Link>} />
        <ul className="divide-y divide-line">
          {gyms.slice(0, 5).map((g) => (
            <li key={g.id}>
              <Link href={`/platform/gyms/${g.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-bg">
                <span className="flex-1 min-w-0 truncate"><b>{g.name}</b></span>
                <Badge tone={g.status === "active" || g.status === "comped" ? "green" : g.status === "trial" ? "blue" : "red"}>{g.status === "comped" ? "Your gym" : g.plan_name}</Badge>
                <span className="text-xs text-muted w-24 text-right">{relDays(g.created_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
