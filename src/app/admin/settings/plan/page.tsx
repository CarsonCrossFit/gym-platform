import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge } from "@/components/ui";
import { FEATURES, STATUS_LABEL, trialDaysLeft, type Account } from "@/lib/plan";
import { fmtDate, fmtDateTime, money, cn } from "@/lib/utils";
import { Check, Minus } from "lucide-react";
import { Run } from "../go-live/client";
import { choosePlan, startSubscription, manageBilling, cancelSoftware } from "@/lib/account-actions";
import { finishSoftwareCheckout } from "@/lib/software-billing";
import { platformStripe } from "@/lib/stripe";
import Link from "@/components/link";
import { SupportAccess } from "./client";

export const metadata = { title: "Plan & billing" };
export const dynamic = "force-dynamic";

type Plan = { key: string; name: string; tagline: string; price_month_cents: number; price_year_cents: number; member_limit: number | null; staff_limit: number | null; location_limit: number; sms_included: number; features: string[]; sort: number };
type Usage = { active_members: number; member_limit: number | null; staff: number; staff_limit: number | null };

const AUDIT_WORD: Record<string, string> = {
  support_granted: "You let support look", support_revoked: "You turned support access off", support_start: "Support opened your gym (look-only)",
  support_end: "Support left your gym", plan_changed: "Plan changed", status_changed: "Account status changed", trial_extended: "Trial extended",
  flags_changed: "Feature switched on or off", subscribed: "Card added, plan started", cancel_requested: "Cancelled at the end of the period",
  cancel_undone: "Cancellation undone", billing_active: "Payment went through", billing_past_due: "A payment didn't go through",
  billing_read_only: "Paused for an unpaid bill", billing_cancelled: "Subscription ended", billing_trial: "Trial with a card on file", trial_ended: "Free trial ended",
  data_exported: "All data downloaded", delete_requested: "Asked to delete the gym and its data", delete_withdrawn: "Delete request withdrawn",
};
type Billing = { stripe_subscription_id: string | null; billing_interval: "month" | "year"; current_period_end: string | null; cancel_at_period_end: boolean; card_label: string | null; past_due_since: string | null; cancelled_at: string | null };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ billing?: string; session_id?: string; every?: string }> }) {
  const ctx = await requireContext(["owner"]);
  const sp = await searchParams;
  // back from Stripe's checkout: save the card subscription now (the webhook does the same, whichever is first)
  if (sp.billing === "done" && sp.session_id && !ctx.support) { try { await finishSoftwareCheckout(sp.session_id, ctx.gymId); } catch { /* the webhook catches up */ } }
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const [{ data: plans }, { data: usage }, { data: grants }, { data: log }, { data: bill }, { data: fresh }] = await Promise.all([
    supabase.from("platform_plans").select("*").eq("is_public", true).order("sort"),
    supabase.rpc("gym_plan_usage", { p_gym: ctx.gymId }),
    supabase.from("support_grants").select("expires_at, revoked_at").eq("gym_id", ctx.gymId).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("expires_at", { ascending: false }).limit(1),
    supabase.from("platform_audit").select("at, action, actor_email, detail").eq("gym_id", ctx.gymId).order("at", { ascending: false }).limit(15),
    supabase.from("gym_accounts").select("stripe_subscription_id, billing_interval, current_period_end, cancel_at_period_end, card_label, past_due_since, cancelled_at").eq("gym_id", ctx.gymId).maybeSingle<Billing>(),
    supabase.rpc("gym_features", { p_gym: ctx.gymId }),
  ]);
  const a: Account = (fresh as Account | null) ?? ctx.account;
  const b: Billing = bill ?? { stripe_subscription_id: null, billing_interval: "month", current_period_end: null, cancel_at_period_end: false, card_label: null, past_due_since: null, cancelled_at: null };
  const subscribed = !!b.stripe_subscription_id && a.status !== "cancelled";
  const every: "month" | "year" = sp.every === "year" || sp.every === "month" ? sp.every : b.billing_interval ?? "month";
  const billingOn = !!platformStripe();
  const cur = ((plans ?? []) as Plan[]).find((p) => p.key === a.plan);
  const priceOf = (p: Plan | undefined, e: "month" | "year") => (p ? (e === "year" ? p.price_year_cents : p.price_month_cents) : 0);
  const u = (usage ?? { active_members: 0, member_limit: null, staff: 0, staff_limit: null }) as Usage;
  const comped = a.status === "comped";
  const days = trialDaysLeft(a);
  const grant = grants?.[0];

  return (
    <div className="space-y-5">
      <Card className="p-5" data-testid="plan-current" data-plan={a.plan} data-status={a.status}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted">Your gym software plan</p>
            <h2 className="text-2xl font-bold">{comped ? "Everything, free" : a.plan_name}</h2>
            <p className="text-sm text-muted mt-1" data-testid="billing-line">
              {comped ? "This is the gym the platform runs on, so it has every feature at no cost."
                : days !== null && subscribed ? `Free trial, ${days === 0 ? "ends today" : `${days} day${days === 1 ? "" : "s"} left`}. ${b.card_label ?? "Your card"} is on file: the first charge of ${money(priceOf(cur, b.billing_interval))} is on ${fmtDate(a.trial_ends_at, tz)}.`
                : days !== null ? `Free trial, ${days === 0 ? "ends today" : `${days} day${days === 1 ? "" : "s"} left`} (until ${fmtDate(a.trial_ends_at, tz)}). Nothing is charged during the trial. Add a card before it ends to keep going.`
                : a.status === "active" && b.cancel_at_period_end ? `Cancelled: everything keeps working until ${fmtDate(b.current_period_end, tz)}, then nothing more is charged.`
                : a.status === "active" ? `${money(priceOf(cur, b.billing_interval))} a ${b.billing_interval}${b.card_label ? ` on ${b.card_label}` : ""}. Next bill ${fmtDate(b.current_period_end, tz)}.`
                : a.status === "past_due" ? "The last payment didn't go through. Stripe will try again over the next few days; update your card to fix it now."
                : a.status === "read_only" ? (subscribed ? "Paused for an unpaid bill: office screens are look-only. Update your card and everything opens again." : "Your free trial ended, so office screens are look-only. Pick a plan and add a card to carry on.")
                : a.status === "cancelled" ? `Cancelled${b.cancelled_at ? ` on ${fmtDate(b.cancelled_at, tz)}` : ""}. Office screens are look-only; pick a plan to start again.`
                : STATUS_LABEL[a.status]}
            </p>
          </div>
          <Badge tone={comped || a.status === "active" ? "green" : a.status === "trial" ? "blue" : "red"}>{STATUS_LABEL[a.status]}</Badge>
        </div>
        {!comped && billingOn && (
          <div className="mt-4 flex flex-wrap gap-2" data-testid="software-billing" data-subscribed={subscribed ? "1" : "0"}>
            {!subscribed && cur && <Run action={startSubscription.bind(null, cur.key, every)} variant="primary" label={`Add a card for ${cur.name} (${money(priceOf(cur, every))}/${every})`} testId="billing-start" />}
            {subscribed && <Run action={manageBilling} label={a.status === "past_due" || a.status === "read_only" ? "Update card" : "Manage billing"} variant={a.status === "past_due" || a.status === "read_only" ? "primary" : "outline"} testId="billing-portal" />}
            {subscribed && b.billing_interval === "month" && cur && !b.cancel_at_period_end && <Run action={choosePlan.bind(null, cur.key, "year")} label={`Pay yearly (${money(cur.price_year_cents)}, 2 months free)`} testId="billing-yearly" />}
            {subscribed && !b.cancel_at_period_end && a.status !== "read_only" && <Run action={cancelSoftware.bind(null, true)} label="Cancel" variant="outline" testId="billing-cancel"
              confirmText="Cancel your gym software? Everything keeps working until the end of the period you've paid for, then staff screens become look-only. Nothing is deleted." />}
            {subscribed && b.cancel_at_period_end && <Run action={cancelSoftware.bind(null, false)} label="Keep my subscription" variant="primary" testId="billing-resume" />}
          </div>
        )}
        {sp.billing === "done" && <p className="mt-3 text-sm text-emerald-700" data-testid="billing-done">{subscribed ? "Thanks, your card is saved." : "Stripe is finishing up. Refresh in a moment."}</p>}
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <Meter label="Active members" used={u.active_members} limit={u.member_limit} testId="usage-members" />
          <Meter label="Staff logins" used={u.staff} limit={u.staff_limit} testId="usage-staff" />
        </div>
      </Card>

      {!comped && (
        <Card>
          <CardHeader title="Plans" subtitle={a.status === "trial" && !subscribed ? "Try any plan during your trial. Add a card before it ends; nothing is charged until then." : "Prices are per gym. A year costs 10 months."}
            action={<div className="flex rounded-xl border border-line p-0.5 text-sm" data-testid="every">
              {(["month", "year"] as const).map((e) => <Link key={e} href={`?every=${e}`} className={cn("px-3 h-8 inline-flex items-center rounded-lg font-medium", every === e ? "bg-brand text-brand-fg" : "text-muted")}>{e === "month" ? "Monthly" : "Yearly"}</Link>)}
            </div>} />
          <div className="grid md:grid-cols-3 gap-4 p-5 pt-0">
            {((plans ?? []) as Plan[]).map((p) => {
              const current = p.key === a.plan;
              return (
                <div key={p.key} className={cn("rounded-2xl border p-4 flex flex-col", current ? "border-brand ring-2 ring-brand" : "border-line")} data-testid="plan-card" data-plan={p.key}>
                  <div className="flex items-center justify-between"><h3 className="font-bold text-lg">{p.name}</h3>{current && <Badge tone="blue">Current</Badge>}</div>
                  <p className="text-sm text-muted">{p.tagline}</p>
                  <p className="mt-3"><span className="text-2xl font-bold">{money(priceOf(p, every))}</span><span className="text-sm text-muted"> /{every}</span></p>
                  <p className="text-xs text-muted">{p.member_limit ? `Up to ${p.member_limit} active members` : "Unlimited members"} · {p.staff_limit ? `${p.staff_limit} staff` : "unlimited staff"}{p.location_limit > 1 ? ` · ${p.location_limit} locations` : ""}</p>
                  <ul className="mt-3 space-y-1 text-sm flex-1">
                    {FEATURES.map((f) => (
                      <li key={f.key} className={cn("flex gap-2", !p.features.includes(f.key) && "text-muted/70")}>
                        {p.features.includes(f.key) ? <Check size={16} className="text-emerald-600 shrink-0 mt-0.5" /> : <Minus size={16} className="shrink-0 mt-0.5" />}{f.label}
                      </li>
                    ))}
                  </ul>
                  {subscribed ? ((!current || b.billing_interval !== every) && <Run action={choosePlan.bind(null, p.key, every)} label={current ? `Pay ${every === "year" ? "yearly" : "monthly"}` : `Switch to ${p.name}`} className="mt-4" testId={`switch-${p.key}`} />)
                    : a.status === "trial" ? (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {!current && <Run action={choosePlan.bind(null, p.key)} label={`Try ${p.name}`} testId={`choose-${p.key}`} />}
                        {billingOn && <Run action={startSubscription.bind(null, p.key, every)} label={current ? "Add a card" : `Add a card for ${p.name}`} variant={current ? "primary" : "outline"} testId={`subscribe-${p.key}`} />}
                      </div>)
                    : billingOn && <Run action={startSubscription.bind(null, p.key, every)} label={`Choose ${p.name}`} variant={current ? "primary" : "outline"} className="mt-4" testId={`subscribe-${p.key}`} />}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {!comped && (
        <Card>
          <CardHeader title="Let support look at your gym" subtitle="If you need help, you can let the support team see your gym for a while. They can look but can't change anything, and every visit is logged below." />
          <div className="px-5 pb-5"><SupportAccess open={!!grant} until={grant ? fmtDateTime(grant.expires_at, tz) : null} /></div>
        </Card>
      )}

      <Card>
        <CardHeader title="Account history" subtitle="Plan changes and support visits for your gym." />
        {log?.length ? (
          <ul className="divide-y divide-line" data-testid="account-log">
            {log.map((l, i) => (
              <li key={i} className="px-5 py-3 text-sm flex flex-wrap justify-between gap-2">
                <span>{AUDIT_WORD[l.action] ?? l.action}{l.action === "plan_changed" && l.detail?.to ? ` to ${String(l.detail.to)}` : ""}{l.actor_email && l.action.startsWith("support_") && !l.action.endsWith("granted") && !l.action.endsWith("revoked") ? ` (${l.actor_email})` : ""}</span>
                <span className="text-muted">{fmtDateTime(l.at, tz)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 pb-5 text-sm text-muted">Nothing yet.</p>}
      </Card>
    </div>
  );
}

function Meter({ label, used, limit, testId }: { label: string; used: number; limit: number | null; testId: string }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const near = limit ? used / limit >= 0.9 : false;
  return (
    <div data-testid={testId} data-used={used} data-limit={limit ?? ""}>
      <div className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className={cn("tabular-nums", near && "text-amber-700 font-semibold")}>{used}{limit ? ` of ${limit}` : " (no limit)"}</span></div>
      <div className="mt-1.5 h-2 rounded-full bg-line overflow-hidden">{limit ? <div className={cn("h-full rounded-full", near ? "bg-amber-500" : "bg-brand")} style={{ width: `${pct}%` }} /> : <div className="h-full w-full bg-emerald-200" />}</div>
    </div>
  );
}
