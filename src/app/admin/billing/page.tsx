import Link from "@/components/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, Empty, Avatar } from "@/components/ui";
import { StatCard, type SparkPoint } from "@/components/stat-card";
import { fmtDate, money } from "@/lib/utils";
import { addDays, dunningSteps, daysBetween } from "@/lib/billing-rules";
import { stripeMode } from "@/lib/stripe";
import { FailedActions } from "./failed-actions";
import { PayStatus } from "@/components/billing-bits";
import { CheckCircle2 } from "lucide-react";

export const metadata = { title: "Billing" };

type MRow = {
  id: string; person_id: string; status: string; next_bill_date: string | null; price_cents: number | null; billing: string;
  classes_remaining: number | null; end_date: string | null; frozen_until: string | null; dunning_started_at: string | null;
  dunning_step: number; booking_locked: boolean; cancel_effective_date: string | null;
  people: { first_name: string; last_name: string; phone: string | null; photo_url: string | null } | null;
  plans: { name: string; interval: string | null } | null;
};

export default async function BillingOverview({ searchParams }: { searchParams: Promise<{ view?: string; days?: string }> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  const supabase = await supabaseServer();
  const g = ctx.gymId;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const monthStart = `${today.slice(0, 8)}01`;
  const sel = "id, person_id, status, next_bill_date, price_cents, billing, classes_remaining, end_date, frozen_until, dunning_started_at, dunning_step, booking_locked, cancel_effective_date, people!memberships_person_id_fkey(first_name, last_name, phone, photo_url), plans(name, interval)";

  const [pays, renew30, failed, packs, frozen, scheduled, series, recent] = await Promise.all([
    isAdmin ? supabase.from("payments").select("amount_cents, refunded_cents, created_at").eq("gym_id", g).in("status", ["succeeded", "partially_refunded"]).gte("created_at", `${monthStart}T00:00:00`) : Promise.resolve({ data: [] }),
    supabase.from("memberships").select(sel).eq("gym_id", g).eq("status", "active").gte("next_bill_date", today).lte("next_bill_date", addDays(today, 30)).is("cancel_effective_date", null).order("next_bill_date"),
    supabase.from("memberships").select(sel).eq("gym_id", g).eq("status", "past_due").order("dunning_started_at", { ascending: true }),
    supabase.from("memberships").select(sel).eq("gym_id", g).eq("status", "active").is("next_bill_date", null).or(`classes_remaining.lte.2,end_date.lte.${addDays(today, 14)}`).order("end_date", { ascending: true, nullsFirst: false }),
    supabase.from("memberships").select(sel).eq("gym_id", g).eq("status", "frozen").order("frozen_until"),
    supabase.from("freezes").select("id, start_date, end_date, membership_id, people(first_name, last_name)").eq("gym_id", g).eq("status", "scheduled").order("start_date"),
    isAdmin ? supabase.rpc("dashboard_series", { p_gym: g }) : Promise.resolve({ data: null }),
    supabase.from("payments").select("id, amount_cents, refunded_cents, status, method, description, created_at, person_id, people(first_name, last_name)").eq("gym_id", g).order("created_at", { ascending: false }).limit(25),
  ]);

  const net = (r: { amount_cents: number; refunded_cents: number }) => r.amount_cents - r.refunded_cents;
  const payRows = (pays.data ?? []) as { amount_cents: number; refunded_cents: number; created_at: string }[];
  const collectedMonth = payRows.reduce((s, r) => s + net(r), 0);
  const collectedToday = payRows.filter((r) => new Date(r.created_at).toLocaleDateString("en-CA", { timeZone: tz }) === today).reduce((s, r) => s + net(r), 0);
  const r30 = (renew30.data ?? []) as unknown as MRow[];
  const r7 = r30.filter((m) => m.next_bill_date! <= addDays(today, 7));
  const failedRows = (failed.data ?? []) as unknown as MRow[];
  const packRows = (packs.data ?? []) as unknown as MRow[];
  const frozenRows = (frozen.data ?? []) as unknown as MRow[];
  const sched = scheduled.data ?? [];
  const rev = (series.data as { revenue_monthly?: { start: string; n: number }[] } | null)?.revenue_monthly;
  const spark: SparkPoint[] | undefined = rev?.map((p) => ({ label: new Date(`${p.start}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }), value: p.n, display: money(p.n) }));
  const sum = (rows: MRow[]) => rows.reduce((s, m) => s + (m.price_cents ?? 0), 0);

  const view = sp.view ?? (failedRows.length ? "failed" : "renewals");
  const days = sp.days === "7" ? 7 : 30;
  const steps = dunningSteps(ctx.settings.rules);
  const testMode = stripeMode() !== "live";
  const active = (v: string, d?: number) => view === v && (d == null || d === days) ? "ring-2 ring-brand border-transparent" : "";

  return (
    <div className="space-y-6">
      <div className={`grid grid-cols-2 gap-4 ${isAdmin ? "lg:grid-cols-6" : "lg:grid-cols-4"}`}>
        {isAdmin && <StatCard label="Collected today" value={money(collectedToday)} href="/admin/billing?view=payments" className={active("payments")} />}
        {isAdmin && <StatCard label="Collected this month" value={money(collectedMonth)} href="/admin/billing?view=payments" spark={spark} sparkLabel="Collected per month" className={active("payments")} />}
        <StatCard label="Renewing in 7 days" value={r7.length} hint={isAdmin ? `${money(sum(r7))} expected` : undefined} href="/admin/billing?view=renewals&days=7" className={active("renewals", 7)} />
        <StatCard label="Renewing in 30 days" value={r30.length} hint={isAdmin ? `${money(sum(r30))} expected` : undefined} href="/admin/billing?view=renewals&days=30" className={active("renewals", 30)} />
        <StatCard label="Failed payments" value={failedRows.length} tone={failedRows.length ? "down" : undefined} hint={failedRows.length ? `${failedRows.filter((m) => m.booking_locked).length} booking-locked` : "All clear"} href="/admin/billing?view=failed" className={active("failed")} />
        <StatCard label="Packs running low" value={packRows.length} hint={`${frozenRows.length} on freeze`} href="/admin/billing?view=packs" className={active("packs")} />
      </div>

      {view === "failed" && (
        <Card>
          <CardHeader title="Failed payments" subtitle={`Follow-up runs on its own: ${steps.map((s) => s.label.replace(/^Day \d+: /, "")).slice(1).join(", ").toLowerCase()}.`} />
          {failedRows.length === 0 ? <Empty icon={<CheckCircle2 size={22} />} title="No failed payments" body="Everyone's card went through." /> : (
            <ul className="divide-y divide-line">
              {failedRows.map((m) => {
                const day = m.dunning_started_at ? daysBetween(new Date(m.dunning_started_at), new Date()) : 0;
                const next = steps.find((s) => s.step > m.dunning_step);
                return (
                  <li key={m.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                    <Avatar name={`${m.people?.first_name} ${m.people?.last_name}`} src={m.people?.photo_url} />
                    <Link href={`/admin/people/${m.person_id}?tab=billing`} className="flex-1 min-w-48">
                      <p className="font-medium">{m.people?.first_name} {m.people?.last_name} {m.booking_locked && <Badge tone="red">Booking locked</Badge>}</p>
                      <p className="text-xs text-muted">{m.plans?.name}{isAdmin && m.price_cents ? ` · ${money(m.price_cents)}` : ""} · day {day} · next: {next ? next.label : "done"}</p>
                    </Link>
                    <FailedActions membershipId={m.id} canSimulate={isAdmin && testMode} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {view === "renewals" && (
        <Card>
          <CardHeader title={`Renewing in the next ${days} days`} subtitle={isAdmin ? `${money(sum(days === 7 ? r7 : r30))} expected` : undefined} />
          <MemberList rows={days === 7 ? r7 : r30} isAdmin={isAdmin} right={(m) => `${fmtDate(m.next_bill_date)}${m.billing !== "stripe" ? ` · ${m.billing === "external" ? "billed in Kilo" : m.billing}` : ""}`} empty="No renewals in this window." />
        </Card>
      )}

      {view === "packs" && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader title="Packs running low or expiring" subtitle="2 or fewer classes left, or expiring in 14 days. A good moment to offer a membership." />
            <MemberList rows={packRows} isAdmin={isAdmin} right={(m) => `${m.classes_remaining ?? "?"} left${m.end_date ? ` · expires ${fmtDate(m.end_date)}` : ""}`} empty="No packs running low." />
          </Card>
          <Card>
            <CardHeader title="On freeze" subtitle={sched.length ? `${sched.length} more scheduled to start soon` : undefined} />
            <MemberList rows={frozenRows} isAdmin={isAdmin} right={(m) => `back ${fmtDate(m.frozen_until)}`} empty="Nobody is frozen." />
          </Card>
        </div>
      )}

      {view === "payments" && isAdmin && (
        <Card>
          <CardHeader title="Recent payments" />
          {!(recent.data ?? []).length ? <Empty title="No payments yet" /> : (
            <ul className="divide-y divide-line">
              {(recent.data ?? []).map((p) => {
                const who = p.people as unknown as { first_name: string; last_name: string } | null;
                return (
                  <li key={p.id}>
                    <Link href={`/admin/people/${p.person_id}?tab=billing`} className="px-5 py-3 flex items-center gap-3 hover:bg-bg">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{who?.first_name} {who?.last_name}</p>
                        <p className="text-xs text-muted">{p.description ?? "Payment"} · {p.method.toUpperCase()} · {fmtDate(p.created_at)}</p>
                      </div>
                      <PayStatus status={p.status} />
                      <span className="font-semibold tabular-nums w-24 text-right">{money(p.amount_cents)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

function MemberList({ rows, isAdmin, right, empty }: { rows: MRow[]; isAdmin: boolean; right: (m: MRow) => string; empty: string }) {
  if (!rows.length) return <p className="px-5 pb-5 text-sm text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((m) => (
        <li key={m.id}>
          <Link href={`/admin/people/${m.person_id}?tab=billing`} className="px-5 py-3 flex items-center gap-3 hover:bg-bg">
            <Avatar name={`${m.people?.first_name} ${m.people?.last_name}`} src={m.people?.photo_url} size={32} />
            <div className="flex-1 min-w-0">
              <p className="font-medium truncate">{m.people?.first_name} {m.people?.last_name}</p>
              <p className="text-xs text-muted">{m.plans?.name}{isAdmin && m.price_cents ? ` · ${money(m.price_cents)}` : ""}</p>
            </div>
            <span className="text-sm text-muted text-right">{right(m)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
