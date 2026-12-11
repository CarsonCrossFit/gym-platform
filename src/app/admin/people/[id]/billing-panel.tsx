import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Empty } from "@/components/ui";
import { PayStatus } from "@/components/billing-bits";
import { fmtDate, fmtDateTime, money } from "@/lib/utils";
import { cardOnFile } from "@/lib/billing";
import { cardsReady } from "@/lib/stripe";
import { PaymentRowActions, CreditButton, UpdateCardButton } from "./billing-client";
import { CreditCard, Receipt } from "lucide-react";

const EVENT_LABEL: Record<string, string> = {
  joined: "Started a membership", freeze: "Freeze", freeze_ended: "Freeze ended", cancel: "Cancellation", cancel_undone: "Cancellation undone",
  plan_change: "Plan changed", payment_failed: "Payment failed", payment_recovered: "Payment recovered", dunning_step: "Failed-payment follow-up",
  refund: "Refund", credit: "Account credit", card_updated: "Card updated",
  bill_date_moved: "Bill date moved", extended: "Free days added", price_changed: "Price changed", freeze_changed: "Freeze end changed",
  pack_adjusted: "Pack adjusted", end_date_set: "End date set", end_date_cleared: "End date removed",
};

export async function BillingPanel({ personId, isAdmin }: { personId: string; isAdmin: boolean }) {
  const supabase = await supabaseServer();
  const [pays, credits, events, card] = await Promise.all([
    supabase.from("payments").select("*").eq("person_id", personId).order("created_at", { ascending: false }).limit(100),
    supabase.from("account_credits").select("amount_cents").eq("person_id", personId),
    supabase.from("billing_events").select("*").eq("person_id", personId).order("created_at", { ascending: false }).limit(30),
    cardOnFile(personId),
  ]);
  const creditBal = (credits.data ?? []).reduce((s, c) => s + c.amount_cents, 0);
  const { data: who } = await supabase.from("people").select("gym_id").eq("id", personId).single();
  const stripeOn = who ? await cardsReady(who.gym_id) : false;
  const paid = (pays.data ?? []).filter((p) => ["succeeded", "partially_refunded"].includes(p.status)).reduce((s, p) => s + p.amount_cents - p.refunded_cents, 0);

  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card>
          <CardHeader title="Payments" subtitle={isAdmin ? `${money(paid)} paid in total` : undefined} />
          {!(pays.data ?? []).length ? <Empty icon={<Receipt size={20} />} title="No payments yet" /> : (
            <ul className="divide-y divide-line">
              {pays.data!.map((p) => (
                <li key={p.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-40">
                    <p className="font-medium">{p.description ?? "Payment"}</p>
                    <p className="text-xs text-muted">
                      {fmtDateTime(p.created_at)} · {p.method.toUpperCase()}
                      {p.refunded_cents > 0 ? ` · ${money(p.refunded_cents)} refunded` : ""}
                      {p.failure_message && p.status === "failed" ? ` · ${p.failure_message}` : ""}
                    </p>
                  </div>
                  <PayStatus status={p.status} />
                  <span className="font-semibold tabular-nums w-20 text-right">{money(p.amount_cents)}</span>
                  <div className="flex gap-1.5">
                    <a href={`/invoice/${p.id}`} className="text-sm font-medium text-brand-strong underline-offset-2 hover:underline" data-testid="staff-invoice">Invoice</a>
                    {isAdmin && ["succeeded", "partially_refunded"].includes(p.status) && <PaymentRowActions paymentId={p.id} maxCents={p.amount_cents - p.refunded_cents} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className="space-y-6">
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 font-semibold"><CreditCard size={18} />Card on file</div>
          <p className="text-sm">{card ?? <span className="text-muted">None saved</span>}</p>
          {stripeOn && <UpdateCardButton personId={personId} />}
        </Card>
        <Card className="p-5 space-y-3">
          <p className="font-semibold">Account credit</p>
          <p className="text-2xl font-semibold">{money(creditBal)}</p>
          <p className="text-xs text-muted">Comes off their next bill automatically.</p>
          {isAdmin && <CreditButton personId={personId} />}
        </Card>
        <Card>
          <CardHeader title="Billing history" />
          {!(events.data ?? []).length ? <p className="px-5 pb-5 text-sm text-muted">Nothing yet.</p> : (
            <ol className="px-5 pb-4 space-y-3">
              {events.data!.map((e) => {
                const d = e.detail as Record<string, string | number>;
                const extra = e.kind === "freeze" ? `${fmtDate(String(d.start))} to ${fmtDate(String(d.end))}` : e.kind === "cancel" ? `${d.reason}${d.effective ? `, last day ${fmtDate(String(d.effective))}` : ""}` : e.kind === "plan_change" ? `to ${d.to}` : e.kind === "dunning_step" ? String(d.label) : e.kind === "refund" || e.kind === "credit" ? `${money(Number(d.amount))}: ${d.reason}` : e.kind === "joined" ? String(d.plan ?? "")
                  : e.kind === "bill_date_moved" || e.kind === "freeze_changed" ? `${fmtDate(String(d.from))} to ${fmtDate(String(d.to))}${d.reason ? `: ${d.reason}` : ""}`
                  : e.kind === "extended" ? `${d.days} days, now ends ${fmtDate(String(d.end_date))}`
                  : e.kind === "price_changed" ? `${money(Number(d.from))} to ${money(Number(d.to))}${d.reason ? `: ${d.reason}` : ""}`
                  : e.kind === "end_date_set" ? `Last day ${fmtDate(String(d.date))}` : "";
                return (
                  <li key={e.id} className="text-sm border-l-2 border-line pl-3">
                    <p className="font-medium">{EVENT_LABEL[e.kind] ?? e.kind}</p>
                    {extra && <p className="text-muted">{extra}</p>}
                    <p className="text-xs text-muted">{fmtDateTime(e.created_at)}</p>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
