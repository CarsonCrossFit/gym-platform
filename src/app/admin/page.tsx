import Link from "next/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Avatar, RiskDot, ButtonLink, Empty, Notice } from "@/components/ui";
import { StatCard, type SparkPoint } from "@/components/stat-card";
import { Funnel } from "@/components/report-charts";
import { relDays, prettyPhone, fmtDate, money } from "@/lib/utils";
import { localDate, fmtTime } from "@/lib/time";
import { programColor } from "@/lib/schedule";
import { Phone, MessageSquareText, CheckCircle2, Circle, PartyPopper, FileSignature, CreditCard, ChevronRight, UserPlus } from "lucide-react";

type Series = { start: string; n: number }[] | null;
const wk = (d: string) => `Week of ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
const mo = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
function toSpark(s: Series, label: (d: string) => string, fmt: (n: number) => string): SparkPoint[] | undefined {
  return s?.map((p) => ({ label: label(p.start), value: Number(p.n), display: fmt(Number(p.n)) }));
}

type Metrics = {
  paying: { now: number; d30: number; change: number; series: { start: string; n: number }[] };
  joins_mtd: number; cancels_mtd: number; net_mtd: number;
  churn: { month: string; start: number; cancelled: number; pct: number | null }[]; churn_avg6: number | null; lifetime_months: number | null;
  funnel: { leads: number; booked: number; showed: number; joined: number; by_source: { source: string; leads: number; joined: number; pct: number | null }[] };
  collected_mtd?: number; collected_last_same_point?: number; collected_last_month?: number; collected_series?: { start: string; n: number }[];
  mrr?: number; failed_mtd?: { count: number; cents: number }; by_plan?: { name: string; cents: number }[]; arpm_cents?: number | null; ltv_cents?: number | null;
};
function vsLast(now: number, then: number, fmt: (n: number) => string) {
  if (!then) return `${fmt(then)} at this point last month`;
  const d = Math.round(((now - then) / then) * 100);
  return `${d >= 0 ? "+" : ""}${d}% vs ${fmt(then)} at this point last month`;
}

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const g = ctx.gymId;
  const d30 = new Date(Date.now() - 30 * 86400000).toISOString();

  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  const [metricsRes, leads, atRisk, waivers, tasks, sample, staffCount, imports, visits30, series, pastDue, setupRes, usageRes] = await Promise.all([
    supabase.rpc("owner_metrics", { p_gym: g }),
    supabase.from("people").select("id", { count: "exact", head: true }).eq("gym_id", g).eq("status", "lead").is("archived_at", null),
    supabase.from("people").select("id, first_name, last_name, phone, risk, last_visit_at, photo_url, status").eq("gym_id", g).in("risk", ["yellow", "red"]).in("status", ["active", "past_due", "trial"]).is("archived_at", null).order("last_visit_at", { ascending: true }).limit(8),
    supabase.from("people_waiver_status").select("person_id, waiver_status, people!inner(status, archived_at, tags)").eq("gym_id", g).in("waiver_status", ["missing", "outdated"]).in("people.status", ["active", "trial", "past_due", "frozen"]).is("people.archived_at", null),
    supabase.from("activities").select("id, body, due_at, person_id, people(first_name, last_name)").eq("gym_id", g).eq("kind", "task").is("done_at", null).lte("due_at", new Date(Date.now() + 86400000).toISOString()).order("due_at").limit(6),
    supabase.from("people").select("id", { count: "exact", head: true }).eq("gym_id", g).eq("is_sample", true),
    supabase.from("gym_users").select("id", { count: "exact", head: true }).eq("gym_id", g).neq("role", "member"),
    supabase.from("import_jobs").select("id", { count: "exact", head: true }).eq("gym_id", g),
    supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("gym_id", g).gte("checked_in_at", d30),
    supabase.rpc("dashboard_series", { p_gym: g }),
    supabase.from("memberships").select("id", { count: "exact", head: true }).eq("gym_id", g).eq("status", "past_due"),
    supabase.rpc("gym_setup_progress", { p_gym: g }),
    ctx.role === "owner" ? supabase.rpc("gym_plan_usage", { p_gym: g }) : Promise.resolve({ data: null }),
  ]);
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  await supabase.rpc("generate_sessions", { p_gym: g });
  const { data: todays } = await supabase.from("class_sessions").select("id, name, starts_at, ends_at, capacity, booked_count, waitlist_count, attended_count, program_key")
    .eq("gym_id", g).eq("status", "scheduled").eq("local_date", localDate(new Date(), tz)).order("starts_at");
  const ser = (series.data ?? {}) as Record<string, Series>;
  const m = (metricsRes.data ?? null) as Metrics | null;
  const goal = Number(ctx.settings.rules.paying_member_goal || 0);
  const payingN = m?.paying.now ?? 0;
  const pct = goal ? Math.min(100, Math.round((payingN / goal) * 100)) : 0;
  const waiverRows = (waivers.data ?? []).filter((w) => !((w.people as unknown as { tags: string[] }).tags ?? []).includes("staff"));
  const red = (atRisk.data ?? []).filter((p) => p.risk === "red").length;

  // the same "Getting started" list the owner console sees for every gym, plus clearing the sample data
  const setup = ((setupRes.data ?? []) as { key: string; label: string; href: string; done: boolean }[]);
  const steps = [
    ...(setup.length ? setup : [
      { key: "brand", done: !!ctx.settings.brand.logo_url || ctx.settings.brand.accent_color !== "#E4572E", label: "Add your logo and brand color", href: "/admin/settings" },
      { key: "staff", done: (staffCount.count ?? 0) > 1, label: "Invite your manager and coaches", href: "/admin/staff" },
      { key: "members", done: (imports.count ?? 0) > 0, label: "Add or import your members", href: "/admin/settings/import" },
    ]),
    { key: "sample", done: (sample.count ?? 0) === 0, label: "Wipe the sample data before going live", href: "/admin/settings/sample-data" },
  ];
  const usage = usageRes.data as { active_members: number; member_limit: number | null; plan_name: string } | null;
  const nearLimit = usage?.member_limit ? usage.active_members >= Math.floor(usage.member_limit * 0.9) : false;
  const showSetup = sp.welcome === "1" || steps.some((s) => !s.done);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ctx.settings.contact.timezone || "America/Los_Angeles" })}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Today</h1>
          <p className="text-muted mt-1">{sp.welcome ? "Welcome aboard. Here's what needs you first." : "What needs you today, then how the gym is doing."}</p>
        </div>
        <ButtonLink href="/admin/people/new"><UserPlus size={16} />Add person</ButtonLink>
      </div>

      {nearLimit && usage && (
        <Notice tone={usage.active_members >= (usage.member_limit ?? 0) ? "red" : "yellow"} title={`${usage.active_members} of ${usage.member_limit} active members on the ${usage.plan_name} plan`}
          action={<ButtonLink href="/admin/settings/plan" size="sm" variant="outline">See plans</ButtonLink>}>
          Nobody gets locked out: members keep booking and paying. A bigger plan gives you room to grow.
        </Notice>
      )}

      {/* 1. what needs doing today */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card data-testid="today-tasks">
            <CardHeader title="My tasks" subtitle="Due today or overdue" action={<Link href="/admin/tasks" className="text-sm font-medium text-brand-strong">See all</Link>} />
            {(tasks.data ?? []).length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted">Nothing due. Nice.</p>
            ) : (
              <ul className="px-5 pb-4 space-y-2">
                {tasks.data!.map((t) => {
                  const p = t.people as unknown as { first_name: string; last_name: string };
                  const overdue = t.due_at && new Date(t.due_at) < new Date(new Date().toDateString());
                  return (
                    <li key={t.id}>
                      <Link href={`/admin/people/${t.person_id}?tab=notes`} className="block rounded-lg border border-line px-3 py-2 hover:border-line-strong">
                        <p className="text-sm font-medium">{t.body}</p>
                        <p className="text-xs text-muted">{p?.first_name} {p?.last_name} · <span className={overdue ? "text-red-600" : ""}>{overdue ? "Overdue, " : "Due "}{fmtDate(t.due_at)}</span></p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader
              title="Members to reach out to today"
              subtitle={`${(atRisk.data ?? []).length} slipping: ${red} red (10+ days or payment issue), ${(atRisk.data ?? []).length - red} yellow (7+ days)`}
              action={<Link href="/admin/people?risk=yellow,red" className="text-sm font-medium text-brand-strong">See all</Link>}
            />
            {(atRisk.data ?? []).length === 0 ? (
              <Empty title="Everyone is showing up" body="Nobody is yellow or red right now." />
            ) : (
              <ul className="divide-y divide-line">
                {atRisk.data!.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                    <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} />
                    <Link href={`/admin/people/${p.id}`} className="flex-1 min-w-0">
                      <p className="font-medium truncate flex items-center gap-2">{p.first_name} {p.last_name}<RiskDot risk={p.risk} /></p>
                      <p className="text-sm text-muted">Last visit {relDays(p.last_visit_at).toLowerCase()}{p.status === "past_due" ? " · payment issue" : ""}</p>
                    </Link>
                    {p.phone && (
                      <div className="flex gap-1">
                        <a href={`sms:${p.phone}`} className="grid h-11 w-11 sm:h-10 sm:w-10 place-items-center rounded-lg border border-line-strong hover:bg-subtle" title={`Text ${prettyPhone(p.phone)}`} aria-label="Text"><MessageSquareText size={17} /></a>
                        <a href={`tel:${p.phone}`} className="grid h-11 w-11 sm:h-10 sm:w-10 place-items-center rounded-lg border border-line-strong hover:bg-subtle" title={`Call ${prettyPhone(p.phone)}`} aria-label="Call"><Phone size={17} /></a>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Link href="/admin/billing?view=failed" className="group flex items-start gap-3 rounded-xl border border-line bg-surface p-5 hover:border-line-strong">
            <div className={`grid h-10 w-10 place-items-center rounded-xl ${(pastDue.count ?? 0) > 0 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}><CreditCard size={18} /></div>
            <div className="flex-1">
              <p className="font-semibold">{(pastDue.count ?? 0) > 0 ? `${pastDue.count} failed payment${pastDue.count === 1 ? "" : "s"}` : "No failed payments"}</p>
              <p className="text-sm text-muted">{(pastDue.count ?? 0) > 0 ? "Send each one their update-card link in one tap." : "Everyone's card went through."}</p>
            </div>
            <ChevronRight size={18} className="text-muted mt-2.5 transition group-hover:translate-x-0.5" />
          </Link>
          <Card>
            <CardHeader title="Today's classes" subtitle={(todays ?? []).length ? `${(todays ?? []).reduce((a, s) => a + s.booked_count, 0)} booked · ${(todays ?? []).reduce((a, s) => a + s.attended_count, 0)} checked in` : undefined}
              action={<Link href="/admin/schedule" className="text-sm font-medium text-brand-strong">Schedule</Link>} />
            {(todays ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No classes today.</p> : (
              <ul className="px-3 pb-3 space-y-1">
                {todays!.map((c) => {
                  const done = new Date(c.ends_at) < new Date();
                  return (
                    <li key={c.id}>
                      <Link href={`/admin/schedule/session/${c.id}`} className={`group flex items-center gap-3 rounded-lg px-2 min-h-11 hover:bg-subtle ${done ? "text-muted" : ""}`}>
                        <span className="h-7 w-1 rounded-full" style={{ background: programColor(c.program_key) }} />
                        <span className="w-[4.5rem] text-sm tabular-nums font-medium whitespace-nowrap">{fmtTime(c.starts_at, tz)}</span>
                        <span className="flex-1 text-sm truncate">{c.name}</span>
                        <span className="text-xs tabular-nums text-muted">{done ? `${c.attended_count} came` : `${c.booked_count}/${c.capacity}`}{c.waitlist_count ? ` +${c.waitlist_count}` : ""}</span>
                        <ChevronRight size={14} className="text-muted opacity-0 group-hover:opacity-100" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Link href="/admin/people?waiver=needs" className="group flex items-start gap-3 rounded-xl border border-line bg-surface p-5 hover:border-line-strong">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-700"><FileSignature size={18} /></div>
            <div className="flex-1">
              <p className="font-semibold">{waiverRows.length ? `${waiverRows.length} need a waiver` : "Every waiver is signed"}</p>
              <p className="text-sm text-muted">Members whose waiver is missing or out of date can&apos;t book classes until they sign.</p>
            </div>
            <ChevronRight size={18} className="text-muted mt-2.5 transition group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>

      {showSetup && (
        <Card className="p-5 overflow-hidden relative">
          <div className="flex items-center gap-2 font-semibold"><PartyPopper size={18} className="text-brand-strong" /> Get set up</div>
          <p className="text-sm text-muted mt-0.5">{steps.filter((s) => s.done).length} of {steps.length} done</p>
          <div className="mt-3 grid sm:grid-cols-2 lg:grid-cols-4 gap-2" data-testid="setup-steps">
            {steps.map((s) => (
              <Link key={s.key} data-step={s.key} data-done={s.done ? "1" : "0"} href={s.href} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 min-h-11 py-2 text-sm hover:border-brand">
                {s.done ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" /> : <Circle size={18} className="text-muted shrink-0" />}
                <span className={s.done ? "text-muted line-through" : "font-medium"}>{s.label}</span>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {/* 2. key numbers */}
      <h2 className="text-lg font-semibold pt-2">How the gym is doing</h2>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Paying members" value={payingN} href="/admin/reports/memberships" cta="Memberships report" className="col-span-2 lg:col-span-1"
          hint={m ? `${m.paying.change > 0 ? "+" : ""}${m.paying.change} vs 30 days ago` : undefined} tone={m && m.paying.change > 0 ? "up" : m && m.paying.change < 0 ? "down" : undefined}
          spark={toSpark(m?.paying.series ?? null, wk, (n) => `${n} paying`)} sparkLabel="Paying members by week">
          {goal > 0 && (
            <>
              <div className="mt-3 h-2 rounded-full bg-zinc-100 overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={payingN} aria-label="Progress to goal"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
              <p className="mt-1.5 text-xs text-muted">{pct}% of your goal of {goal} ({Math.max(0, goal - payingN)} to go)</p>
            </>
          )}
        </StatCard>
        {isAdmin && m?.collected_mtd != null ? (
          <StatCard label="Collected this month" value={money(m.collected_mtd)} href="/admin/reports/revenue?preset=12m" cta="Revenue report"
            hint={vsLast(m.collected_mtd, m.collected_last_same_point ?? 0, money)} tone={m.collected_mtd >= (m.collected_last_same_point ?? 0) ? "up" : "down"}
            spark={toSpark(m.collected_series ?? null, mo, (n) => money(n))} sparkLabel="Collected per month" />
        ) : (
          <StatCard label="Visits, last 30 days" value={visits30.count ?? 0} href="/admin/reports/attendance" spark={toSpark(ser.visits_weekly, wk, (n) => `${n} visits`)} sparkLabel="Visits per week" />
        )}
        {isAdmin && m?.mrr != null ? (
          <StatCard label="Monthly recurring (MRR)" value={money(m.mrr)} href="/admin/reports/memberships" cta="By plan"
            hint={m.failed_mtd && m.failed_mtd.count > 0 ? `${m.failed_mtd.count} failed this month (${money(m.failed_mtd.cents)})` : "No failed payments this month"} tone={m.failed_mtd && m.failed_mtd.count > 0 ? "down" : undefined} />
        ) : (
          <StatCard label="Open leads" value={leads.count ?? 0} href="/admin/leads" spark={toSpark(ser.leads_weekly, wk, (n) => `${n} new`)} sparkLabel="New leads per week" />
        )}
        <StatCard label="Net growth this month" value={m ? `${m.net_mtd > 0 ? "+" : ""}${m.net_mtd}` : "—"} href="/admin/reports/churn" cta="Joins and cancels"
          hint={m ? `${m.joins_mtd} joined · ${m.cancels_mtd} cancelled` : undefined} tone={m && m.net_mtd > 0 ? "up" : m && m.net_mtd < 0 ? "down" : undefined}
          spark={toSpark(ser.joins_monthly, mo, (n) => `${n} joined`)} sparkLabel="New members per month" />
        <StatCard label="Monthly churn" value={m?.churn_avg6 != null ? `${m.churn_avg6}%` : "—"} href="/admin/reports/churn" cta="Churn report"
          hint={m ? [m.lifetime_months ? `avg stay ${m.lifetime_months} mo` : null, isAdmin && m.ltv_cents ? `LTV ${money(m.ltv_cents)}` : null].filter(Boolean).join(" · ") || "Average of the last 6 months" : undefined}
          spark={m?.churn?.map((c) => ({ label: mo(c.month), value: Number(c.pct ?? 0), display: `${c.pct ?? 0}% (${c.cancelled} of ${c.start})` }))} sparkLabel="Churn by month" />
      </div>
      <details className="text-xs text-muted -mt-2">
        <summary className="cursor-pointer w-fit hover:text-ink">How these are calculated</summary>
        <ul className="mt-2 space-y-1 max-w-3xl list-disc pl-5">
          <li><b>Paying members</b>: people with a membership on a recurring plan that has started, hasn&apos;t ended and isn&apos;t frozen. Packs, drop-ins, trials and staff don&apos;t count.</li>
          {isAdmin && <li><b>Collected</b>: payments that went through, less refunds, by the day they were paid. Compared with last month up to the same day.</li>}
          {isAdmin && <li><b>MRR</b>: what today&apos;s paying members pay per month (weekly plans × 52 ÷ 12).</li>}
          <li><b>Monthly churn</b>: members whose paid membership ended that month (without switching plans) ÷ paying members on the 1st, averaged over the last 6 full months. <b>Average stay</b> = 1 ÷ churn{isAdmin ? <>; <b>LTV</b> = average monthly payment per member × average stay</> : null}.</li>
          <li><b>Lead conversion</b>: leads created in the last 30 days who became members ÷ all leads created in those 30 days.</li>
        </ul>
      </details>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className={isAdmin ? "" : "lg:col-span-3"}>
          <CardHeader title="Leads, last 30 days" subtitle={m ? `${m.funnel.leads} leads · ${m.funnel.leads ? Math.round((100 * m.funnel.joined) / m.funnel.leads) : 0}% became members` : undefined}
            action={<Link href="/admin/reports/leads" className="text-sm font-medium text-brand-strong">Report</Link>} />
          {m && <Funnel steps={[{ label: "Leads", n: m.funnel.leads }, { label: "Booked an intro", n: m.funnel.booked }, { label: "Came to the intro", n: m.funnel.showed }, { label: "Joined", n: m.funnel.joined }]} />}
          {m && m.funnel.by_source.length > 0 && (
            <table className="w-full text-sm mb-3">
              <thead><tr className="text-xs text-muted text-left border-t border-line"><th className="px-5 py-2 font-medium">Source</th><th className="px-2 py-2 font-medium text-right">Leads</th><th className="px-2 py-2 font-medium text-right">Joined</th><th className="px-5 py-2 font-medium text-right">Rate</th></tr></thead>
              <tbody>{m.funnel.by_source.slice(0, 6).map((r) => <tr key={r.source}><td className="px-5 py-1">{r.source}</td><td className="px-2 py-1 text-right tabular-nums">{r.leads}</td><td className="px-2 py-1 text-right tabular-nums">{r.joined}</td><td className="px-5 py-1 text-right tabular-nums">{r.pct ?? 0}%</td></tr>)}</tbody>
            </table>
          )}
        </Card>
        {isAdmin && m?.by_plan && (
          <Card className="lg:col-span-2">
            <CardHeader title="Collected this month, by plan" subtitle={m.arpm_cents ? `Average member pays ${money(m.arpm_cents)} a month` : undefined}
              action={<Link href="/admin/reports/revenue?preset=mtd" className="text-sm font-medium text-brand-strong">Report</Link>} />
            {m.by_plan.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No payments yet this month.</p> : (
              <ul className="px-5 pb-5 space-y-2.5">
                {m.by_plan.slice(0, 8).map((p) => {
                  const max = Math.max(...m.by_plan!.map((x) => x.cents), 1);
                  return (
                    <li key={p.name} title={`${p.name}: ${money(p.cents)}`}>
                      <div className="flex justify-between text-sm"><span className="truncate">{p.name}</span><span className="tabular-nums font-medium">{money(p.cents)}</span></div>
                      <div className="mt-1 h-2 rounded-full bg-zinc-100 overflow-hidden"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((p.cents / max) * 100)}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
