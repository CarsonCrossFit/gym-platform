import { notFound } from "next/navigation";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, PageHeader } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { SetCrumb } from "@/components/breadcrumbs";
import { money, relDays, fmtDate, fmtDateTime, cn } from "@/lib/utils";
import { gymHealth, type PlatformGym } from "@/lib/platform-health";
import { FEATURES, STATUS_LABEL } from "@/lib/plan";
import { CheckCircle2, Circle } from "lucide-react";
import { PlanStatus, FlagRow, NoteBox, SupportButton, DeleteGym, OwnerTwoStepReset, DomainMark } from "./client";
import { gymSubdomain, hostingConnected } from "@/lib/domains";

export const dynamic = "force-dynamic";

export default async function PlatformGym({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: all }, { data: plans }, { data: setup }, { data: log }, { data: mine }, { data: bill }] = await Promise.all([
    supabase.rpc("platform_gyms"),
    supabase.from("platform_plans").select("key, name, features, sort").order("sort"),
    supabase.rpc("gym_setup_progress", { p_gym: id }),
    supabase.from("platform_audit").select("at, action, actor_email, detail").eq("gym_id", id).order("at", { ascending: false }).limit(20),
    supabase.from("gym_users").select("role").eq("gym_id", id).eq("user_id", user?.id ?? "").maybeSingle(),
    supabase.from("gym_accounts").select("stripe_customer_id, stripe_subscription_id, card_label, current_period_end, cancel_at_period_end, past_due_since, stripe_connect_id, stripe_connect_ready, uses_platform_stripe, delete_requested_at, exported_at").eq("gym_id", id).maybeSingle(),
  ]);
  const g = ((all ?? []) as PlatformGym[]).find((x) => x.id === id);
  if (!g) notFound();
  const h = gymHealth(g);
  // owners and managers, and whether they use two-step sign-in (for lost-phone resets)
  const adminDb = supabaseAdmin();
  const [{ data: leads }, { data: ts }, { data: doms }] = await Promise.all([
    adminDb.from("gym_users").select("user_id, email, role").eq("gym_id", id).in("role", ["owner", "manager"]).not("user_id", "is", null),
    supabase.rpc("gym_two_step", { p_gym: id }),
    adminDb.from("gym_domains").select("id, domain, status").eq("gym_id", id).order("created_at"),
  ]);
  const phonesOf = new Map(((ts ?? []) as { user_id: string; factors: number }[]).map((r) => [r.user_id, r.factors]));
  const plan = (plans ?? []).find((p) => p.key === g.plan_key);
  const items = (setup ?? []) as { key: string; label: string; done: boolean }[];

  return (
    <div className="space-y-5">
      <SetCrumb id={id} label={g.name} />
      <PageHeader title={g.name} subtitle={<>{g.owner_email ?? "No owner email"} · joined {fmtDate(g.created_at)} · /g/{g.slug}</>} />

      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4 [&>*]:w-[14rem] [&>*]:shrink-0 sm:[&>*]:w-auto">
        <Card className="p-4"><p className="text-xs text-muted font-medium">Plan</p><p className="text-xl font-semibold mt-1">{g.plan_name}</p><Badge tone={g.status === "active" || g.status === "comped" ? "green" : g.status === "trial" ? "blue" : "red"}>{STATUS_LABEL[g.status]}</Badge>{g.status === "trial" && g.trial_ends_at && <p className="text-xs text-muted mt-1">Trial ends {fmtDate(g.trial_ends_at)}</p>}</Card>
        <Card className="p-4"><p className="text-xs text-muted font-medium">Pays you</p><p className="text-xl font-semibold mt-1">{g.mrr_cents ? `${money(g.mrr_cents)}/mo` : "Nothing yet"}</p><p className="text-xs text-muted" data-testid="gym-billing">{g.status === "comped" ? "Free" : bill?.stripe_subscription_id ? <>{bill.card_label ?? "Card on file"} · {g.billing_interval === "year" ? "yearly" : "monthly"}{bill.cancel_at_period_end ? ` · cancels ${fmtDate(bill.current_period_end)}` : bill.current_period_end ? ` · next bill ${fmtDate(bill.current_period_end)}` : ""}{bill.stripe_customer_id && <> · <a className="underline" target="_blank" rel="noreferrer" href={`https://dashboard.stripe.com/customers/${bill.stripe_customer_id}`}>Stripe</a></>}</> : "No card yet"}</p>
          <p className="text-xs text-muted">Member payments: {bill?.uses_platform_stripe && !bill?.stripe_connect_id ? "your Stripe account" : bill?.stripe_connect_id ? (bill.stripe_connect_ready ? "their own Stripe" : "their Stripe, not ready") : "not set up"}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted font-medium">Active members</p><p className="text-xl font-semibold mt-1">{g.active_members}{g.member_limit && g.status !== "comped" ? ` of ${g.member_limit}` : ""}</p><p className="text-xs text-muted">{g.checkins_14} check-ins in 2 weeks (before: {g.checkins_prev_14})</p></Card>
        <Card className="p-4" data-testid="gym-health" data-label={h.label}><p className="text-xs text-muted font-medium">Health</p><p className={cn("text-xl font-semibold mt-1", h.label === "Healthy" ? "text-emerald-700" : h.label === "Watch" ? "text-amber-700" : "text-red-700")}>{h.label} <span className="text-sm text-muted font-normal">{h.score}/100</span></p><p className="text-xs text-muted">Staff last signed in: {relDays(g.last_staff_login)}</p></Card>
      </div>
      {h.reasons.length > 0 && <p className="text-sm text-muted">Why: {h.reasons.join(" · ")}</p>}

      <div className="grid lg:grid-cols-[1fr_380px] gap-5 items-start">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Plan and status" subtitle={bill?.stripe_subscription_id ? "This gym pays by card. Changes here only change what the app unlocks, not what Stripe charges: for a price change, ask them to switch plans on their Plan & billing page." : "Changes here take effect right away."} />
            <div className="px-5 pb-5"><PlanStatus gym={id} plan={g.plan_key} interval={g.billing_interval} status={g.status} plans={(plans ?? []).map((p) => ({ key: p.key, name: p.name }))} /></div>
          </Card>
          <PhoneFold header title="Feature switches" subtitle="Turn one feature on or off for this gym only, whatever their plan says.">
            <ul className="divide-y divide-line">
              {FEATURES.map((f) => (
                <FlagRow key={f.key} gym={id} feature={f.key} label={f.label} inPlan={g.status === "comped" || !!plan?.features.includes(f.key)} flag={g.flags?.[f.key]} />
              ))}
            </ul>
          </PhoneFold>
        </div>
        <div className="space-y-5">
          <Card className="p-5 space-y-3">
            <h3 className="font-semibold">Support</h3>
            <SupportButton gym={id} open={g.support_open} own={!!mine} />
            {(leads ?? []).length > 0 && (
              <div className="border-t border-line pt-3" data-testid="owner-two-step">
                <p className="text-sm font-medium">Two-step sign-in</p>
                <ul className="mt-1 space-y-2">
                  {(leads ?? []).map((l) => {
                    const n = phonesOf.get(l.user_id) ?? 0;
                    return (
                      <li key={l.user_id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="flex-1 min-w-0 truncate">{l.email ?? "Login"} <span className="text-muted">({l.role}) · {n ? "on" : "off"}</span></span>
                        {n > 0 && l.user_id !== user?.id && <OwnerTwoStepReset gym={id} userId={l.user_id} email={l.email ?? "this person"} />}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Card>
          <PhoneFold header title="Getting started" subtitle={`${g.setup_done} of ${g.setup_total} done`}>
            <ul className="px-5 pb-4 space-y-1.5" data-testid="gym-setup">
              {items.map((i) => <li key={i.key} className="flex gap-2 text-sm">{i.done ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" /> : <Circle size={18} className="text-muted shrink-0" />}<span className={i.done ? "text-muted" : ""}>{i.label}</span></li>)}
            </ul>
          </PhoneFold>
          <Card className="p-5 space-y-2" data-testid="gym-web-address">
            <h3 className="font-semibold">Web address</h3>
            <p className="text-sm">{gymSubdomain(g.slug) ?? <span className="text-muted">Set APP_DOMAIN to give every gym its own address.</span>}</p>
            {(doms ?? []).map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1 min-w-0 break-all">{d.domain}</span>
                <Badge tone={d.status === "active" ? "green" : d.status === "failed" ? "red" : "yellow"}>{d.status === "active" ? "Connected" : d.status === "failed" ? "Problem" : "Waiting"}</Badge>
                {!hostingConnected() && <DomainMark gym={id} id={d.id} active={d.status === "active"} />}
              </div>
            ))}
            {!hostingConnected() && (doms ?? []).some((d) => d.status !== "active") && <p className="text-xs text-muted">Add the domain in Vercel (Project &gt; Settings &gt; Domains), then press Mark connected. Or set VERCEL_TOKEN and VERCEL_PROJECT_ID so this happens by itself.</p>}
          </Card>
          <Card className="p-5 space-y-2"><h3 className="font-semibold">Note</h3><NoteBox gym={id} note={g.note ?? ""} /></Card>
          {!bill?.uses_platform_stripe && g.status !== "comped" && (
            <Card className="p-5 space-y-2" data-testid="console-data">
              <h3 className="font-semibold">Delete gym</h3>
              {bill?.delete_requested_at && <p className="text-sm font-medium text-red-700" data-testid="delete-requested">The owner asked for deletion on {fmtDate(bill.delete_requested_at)}. The terms promise it within 30 days.</p>}
              {bill?.exported_at && <p className="text-xs text-muted">Owner last downloaded their data {fmtDateTime(bill.exported_at)}.</p>}
              {g.status === "cancelled" || ((g.status === "trial" || g.status === "read_only") && !bill?.stripe_subscription_id)
                ? <DeleteGym gym={id} name={g.name} />
                : <p className="text-sm text-muted">Only a cancelled gym (or a trial with no card) can be deleted. This one is {STATUS_LABEL[g.status].toLowerCase()}.</p>}
            </Card>
          )}
          <Card>
            <CardHeader title="Activity" />
            <ul className="divide-y divide-line text-sm">
              {(log ?? []).map((l, i) => <li key={i} className="px-5 py-2.5 flex justify-between gap-2"><span>{l.action.replaceAll("_", " ")}{l.detail?.to ? ` → ${String(l.detail.to)}` : ""}</span><span className="text-muted whitespace-nowrap">{fmtDateTime(l.at)}</span></li>)}
              {!log?.length && <li className="px-5 py-3 text-muted">Nothing yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
