import Link from "@/components/link";
import { ownPlans } from "@/lib/member";
import { freezeStatus } from "@/lib/billing";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Badge, ButtonLink } from "@/components/ui";
import { PayStatus } from "@/components/billing-bits";
import { fmtDate, money } from "@/lib/utils";
import { intervalLabel } from "@/lib/billing-rules";
import { cardOnFile, completeCheckout } from "@/lib/billing";
import { getStripe, withGymStripe, cardsReady } from "@/lib/stripe";
import { MemberMembershipActions, UpdateCard } from "./client";
import { ChevronLeft } from "lucide-react";

export const metadata = { title: "My membership" };

export default async function MyMembership({ searchParams }: { searchParams: Promise<{ updated?: string; session_id?: string; do?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  if (sp.session_id && getStripe()) { try { await withGymStripe(ctx.gymId, () => completeCheckout(sp.session_id!)); } catch { /* the webhook will catch up */ } }
  const supabase = await supabaseServer();
  const me = ctx.personId;
  const [{ data: ms }, { data: pays }, { data: plans }] = await Promise.all([
    me ? supabase.from("memberships").select("*").eq("person_id", me).in("status", ["active", "frozen", "past_due"]).order("start_date", { ascending: false }) : Promise.resolve({ data: [] }),
    me ? supabase.from("payments").select("id, amount_cents, refunded_cents, status, description, created_at, receipt_url").eq("person_id", me).order("created_at", { ascending: false }).limit(6) : Promise.resolve({ data: [] }),
    supabase.from("plans").select("id, name, price_cents, interval, kind").eq("gym_id", ctx.gymId).eq("visible_online", true).eq("is_active", true).order("price_cents", { ascending: false }),
  ]);
  const [card, planOf, freezes] = await Promise.all([me ? cardOnFile(me) : Promise.resolve(null), ownPlans(ctx.gymId, ms ?? []), freezeStatus((ms ?? []).map((m) => m.id), ctx.settings.rules)]);
  const rules = ctx.settings.rules;

  return (
    <div className="space-y-5">
      <Link href="/app/account" className="inline-flex items-center gap-1 text-sm text-muted -mb-2"><ChevronLeft size={16} />Account</Link>
      <h1 className="text-2xl font-bold tracking-tight">My membership</h1>
      {sp.updated && <Card className="p-4 border-emerald-200 bg-emerald-50 text-emerald-900 text-sm">Thanks! Your payment method is saved{ms?.some((m) => m.status === "past_due") ? " and we're retrying your payment now" : ""}.</Card>}

      {!(ms ?? []).length ? (
        <Card className="p-5 space-y-3">
          <p className="font-semibold">No active membership</p>
          <p className="text-sm text-muted">Pick a plan to get started.</p>
          <ButtonLink href={`/join/${ctx.gymSlug}`} className="w-full" size="lg">See plans</ButtonLink>
        </Card>
      ) : ms!.map((m) => {
        const plan = m.plan_id ? planOf.get(m.plan_id) ?? null : null;
        const recurring = !!plan?.interval && plan.interval !== "once";
        return (
          <Card key={m.id} className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold">{plan?.name}</p>
                <p className="text-sm text-muted">{m.price_cents != null ? `${money(m.price_cents)}${intervalLabel(plan?.interval)}` : ""}{plan?.contract_months ? ` · ${plan.contract_months}-month commitment` : ""}</p>
              </div>
              <Badge tone={m.status === "active" ? "green" : m.status === "past_due" ? "red" : "gray"}>{m.status === "past_due" ? "Payment due" : m.status === "frozen" ? "Frozen" : "Active"}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {recurring && m.status !== "frozen" && !m.cancel_effective_date && <div><dt className="text-muted">Next bill</dt><dd className="font-medium">{fmtDate(m.next_bill_date)}</dd></div>}
              {recurring && m.status !== "frozen" && !m.cancel_effective_date && <div><dt className="text-muted">Amount</dt><dd className="font-medium">{money(m.price_cents)}</dd></div>}
              {m.status === "frozen" && <div><dt className="text-muted">Back on</dt><dd className="font-medium">{fmtDate(m.frozen_until)}</dd></div>}
              {m.cancel_effective_date && <div className="col-span-2"><dt className="text-muted">Last day</dt><dd className="font-medium">{fmtDate(m.cancel_effective_date)}. You won&apos;t be charged again.</dd></div>}
              {m.classes_remaining != null && <div><dt className="text-muted">Classes left</dt><dd className="font-medium">{m.classes_remaining}</dd></div>}
              {m.end_date && !recurring && <div><dt className="text-muted">Expires</dt><dd className="font-medium">{fmtDate(m.end_date)}</dd></div>}
            </dl>
            {recurring && freezes.get(m.id) && (() => {
              const f = freezes.get(m.id)!;
              return (
                <p className="text-sm text-muted" data-testid="freezes-left">
                  <span className={f.left ? "font-medium text-ink" : "font-medium text-red-700"}>{f.left} of {f.perYear} freeze{f.perYear === 1 ? "" : "s"} left</span> this year
                  {f.left ? ` · up to ${f.maxWeeks} weeks each` : f.nextOpens ? ` · next one opens ${fmtDate(f.nextOpens)}` : ""}{f.left && f.feeCents ? ` · ${money(f.feeCents)} fee` : ""}
                </p>
              );
            })()}
            {m.status === "past_due" && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-900">
                Your last payment didn&apos;t go through{m.booking_locked ? ", so booking is paused" : ""}. Update your card and we&apos;ll retry right away.
              </div>
            )}
            {recurring && (
              <MemberMembershipActions
                m={{ id: m.id, status: m.status, next_bill_date: m.next_bill_date, cancel_effective_date: m.cancel_effective_date, plan_name: plan?.name ?? "membership", price_cents: m.price_cents }}
                plans={(plans ?? []).filter((p) => p.interval && p.interval !== "once" && p.id !== m.plan_id)}
                maxWeeks={Number(rules.freeze_max_weeks ?? 8)} opening={sp.do} allowance={freezes.get(m.id)} reviewUrl={ctx.settings.contact.google_review_url || null} gymName={ctx.gymName}
              />
            )}
          </Card>
        );
      })}

      <Card className="p-5 space-y-2 scroll-mt-20" id="card">
        <p className="text-xs text-muted">Payment method</p>
        <p className="font-medium">{card ?? "None saved"}</p>
        {(await cardsReady(ctx.gymId)) && <UpdateCard />}
      </Card>

      <section>
        <div className="flex items-center justify-between mb-2"><h2 className="font-semibold">Payments</h2><Link href="/app/invoices" className="text-sm font-medium text-brand-strong" data-testid="all-invoices">All invoices</Link></div>
        <Card>
          {!(pays ?? []).length ? <p className="p-4 text-sm text-muted">No payments yet.</p> : (
            <ul className="divide-y divide-line">
              {pays!.map((p) => (
                <li key={p.id}>
                  <Link href={`/invoice/${p.id}`} className="px-4 py-3 flex items-center gap-3 active:bg-bg">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{p.description ?? "Payment"}</p>
                      <p className="text-xs text-muted">{fmtDate(p.created_at)} · Invoice</p>
                    </div>
                    <PayStatus status={p.status} />
                    <span className="font-semibold tabular-nums">{money(p.amount_cents)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  );
}
