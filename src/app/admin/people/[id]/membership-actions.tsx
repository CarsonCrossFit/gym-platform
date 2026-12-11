"use client";
import { copyText } from "@/lib/copy";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { Dialog } from "@/components/dialog";
import { Result } from "@/components/form-bits";
import { money } from "@/lib/utils";
import { CANCEL_REASONS } from "@/lib/billing-rules";
import {
  freezeAction, endFreezeAction, cancelAction, undoCancelAction, previewChangeAction, changePlanAction,
  recordCashAction, simulateDunningDay, sellPlanAction,
  moveBillDateAction, extendAction, customPriceAction, editFreezeAction, adjustPackAction, setEndDateAction,
} from "@/app/admin/billing/actions";
import { Snowflake, XCircle, ArrowLeftRight, Banknote, FastForward, Undo2, Loader2, Plus, Sun, SlidersHorizontal, CalendarClock, Gift, Tag, CalendarX, Ticket } from "lucide-react";

type R = { error?: string; ok?: string } | null;
export type MembershipLite = {
  id: string; status: string; billing: string; next_bill_date: string | null; cancel_effective_date: string | null;
  plan_name: string; price_cents: number | null;
  /** for the Adjust tools */
  frozen_until?: string | null; end_date?: string | null; classes_remaining?: number | null; plan_price_cents?: number | null;
  /** "1 of 2 freezes left this year" */
  freezes_note?: string | null;
  /** end of the current or upcoming freeze, if any */
  freeze_end?: string | null;
};
export type PlanLite = { id: string; name: string; price_cents: number; interval: string | null; kind: string };

export function MembershipActions({ m, plans, maxWeeks, isAdmin, testMode }: { m: MembershipLite; plans: PlanLite[]; maxWeeks: number; isAdmin: boolean; testMode: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "freeze" | "cancel" | "change" | "cash" | "adjust">(null);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<R>, close = true) => start(async () => {
    const r = await fn();
    setRes(r);
    if (r && !r.error) { if (close) setOpen(null); router.refresh(); }
  });
  const live = ["active", "past_due", "frozen"].includes(m.status);
  const pack = m.classes_remaining != null || (!m.next_bill_date && !!m.end_date);
  if (!live && !(m.status === "expired" && pack)) return null;
  const adjustBtn = <Button size="sm" variant="outline" onClick={() => { setRes(null); setOpen("adjust"); }} data-testid="adjust-billing"><SlidersHorizontal size={14} />Adjust</Button>;
  const adjustDialog = (
    <Dialog open={open === "adjust"} onClose={() => setOpen(null)} title={`Adjust ${m.plan_name}`}>
      <BillingTools m={m} pending={pending} onRun={(fn) => act(fn)} />
      <div className="mt-2"><Result state={res} /></div>
    </Dialog>
  );
  if (!live) return <div className="flex flex-col items-end gap-1">{adjustBtn}{!open && <Result state={res} />}{adjustDialog}</div>;

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap gap-1.5 justify-end">
        {m.status === "frozen"
          ? <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => endFreezeAction(m.id))}><Sun size={14} />End freeze</Button>
          : <Button size="sm" variant="outline" onClick={() => { setRes(null); setOpen("freeze"); }}><Snowflake size={14} />Freeze</Button>}
        {!pack && <Button size="sm" variant="outline" onClick={() => { setRes(null); setOpen("change"); }}><ArrowLeftRight size={14} />Change plan</Button>}
        {adjustBtn}
        {m.billing === "cash" && <Button size="sm" variant="outline" onClick={() => { setRes(null); setOpen("cash"); }}><Banknote size={14} />Record payment</Button>}
        {m.cancel_effective_date
          ? <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => undoCancelAction(m.id))}><Undo2 size={14} />Undo cancel</Button>
          : <Button size="sm" variant="ghost" className="text-red-600" onClick={() => { setRes(null); setOpen("cancel"); }}><XCircle size={14} />Cancel</Button>}
        {m.status === "past_due" && isAdmin && testMode && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => simulateDunningDay(m.id), false)} title="Test mode only">
            {pending ? <Loader2 size={14} className="animate-spin" /> : <FastForward size={14} />}Simulate dunning day
          </Button>
        )}
      </div>
      {!open && <Result state={res} />}

      <Dialog open={open === "freeze"} onClose={() => setOpen(null)} title={`Freeze ${m.plan_name}`}>
        {m.freezes_note && <p className="text-sm text-muted mb-3" data-testid="staff-freezes-left">{m.freezes_note}. Owners and managers can go past it with "Override the limits" below.</p>}
        <FreezeForm maxWeeks={maxWeeks} nextBill={m.next_bill_date} isAdmin={isAdmin} pending={pending}
          onSubmit={(start, weeks, reason, fee, force) => act(() => freezeAction(m.id, start, weeks, reason, fee, force))} />
        <div className="mt-2"><Result state={res} /></div>
      </Dialog>

      <Dialog open={open === "cancel"} onClose={() => setOpen(null)} title={`Cancel ${m.plan_name}`}>
        <CancelForm nextBill={m.next_bill_date} pending={pending} onSubmit={(when, reason, comment) => act(() => cancelAction(m.id, when, reason, comment))} />
        <div className="mt-2"><Result state={res} /></div>
      </Dialog>

      {adjustDialog}

      <Dialog open={open === "change"} onClose={() => setOpen(null)} title="Change plan">
        <ChangePlan allowNext membershipId={m.id} plans={plans.filter((p) => p.interval && p.interval !== "once")} onDone={() => { setOpen(null); router.refresh(); }} />
      </Dialog>

      <Dialog open={open === "cash"} onClose={() => setOpen(null)} title="Record a cash or check payment">
        <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); act(() => recordCashAction(m.id, f.get("method") as "cash" | "check", String(f.get("amount")))); }} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Method"><Select name="method"><option value="cash">Cash</option><option value="check">Check</option></Select></Field>
            <Field label="Amount ($)"><Input name="amount" inputMode="decimal" defaultValue={m.price_cents ? (m.price_cents / 100).toString() : ""} required /></Field>
          </div>
          <Button className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Record payment</Button>
          <Result state={res} />
        </form>
      </Dialog>
    </div>
  );
}

export function FreezeForm({ maxWeeks, nextBill, isAdmin, pending, onSubmit, compact }: {
  maxWeeks: number; nextBill: string | null; isAdmin?: boolean; pending: boolean; compact?: boolean;
  onSubmit: (start: string, weeks: number, reason: string, fee: string, force: boolean) => void;
}) {
  const today = new Date().toLocaleDateString("en-CA");
  const [weeks, setWeeks] = useState(2);
  const [when, setWhen] = useState<"today" | "next">("today");
  const [reason, setReason] = useState("");
  const [fee, setFee] = useState("");
  const [force, setForce] = useState(false);
  const back = new Date(`${when === "next" && nextBill ? nextBill : today}T12:00:00`);
  back.setDate(back.getDate() + weeks * 7);
  const choices = Array.from({ length: Math.max(maxWeeks, 4) }, (_, i) => i + 1).filter((w) => w <= maxWeeks || force);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(when === "next" && nextBill ? nextBill : today, weeks, reason, fee, force); }} className="space-y-4">
      <div>
        <p className="text-sm font-medium mb-2">How long?</p>
        <div className="flex flex-wrap gap-2">
          {choices.map((w) => (
            <button type="button" key={w} onClick={() => setWeeks(w)} className={`h-11 min-w-16 px-3 rounded-lg border text-sm font-medium ${weeks === w ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>
              {w} wk{w > 1 ? "s" : ""}
            </button>
          ))}
        </div>
      </div>
      {nextBill && (
        <div>
          <p className="text-sm font-medium mb-2">Starting</p>
          <div className="grid grid-cols-2 gap-2">
            {(["today", "next"] as const).map((v) => (
              <button type="button" key={v} onClick={() => setWhen(v)} className={`h-11 rounded-lg border text-sm font-medium ${when === v ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>
                {v === "today" ? "Today" : `Next bill (${new Date(`${nextBill}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })})`}
              </button>
            ))}
          </div>
        </div>
      )}
      {!compact && <Field label="Reason (optional)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Travel, injury..." /></Field>}
      {isAdmin && !compact && (
        <div className="grid grid-cols-2 gap-3 items-end">
          <Field label="Freeze fee ($)"><Input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" placeholder="Gym default" /></Field>
          <label className="flex items-center gap-2 text-sm h-11"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="h-4 w-4" />Override limits</label>
        </div>
      )}
      <p className="text-sm text-muted">Billing pauses and starts again on <span className="font-medium text-ink">{back.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>.</p>
      <Button size="lg" className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Freeze for {weeks} week{weeks > 1 ? "s" : ""}</Button>
    </form>
  );
}

function CancelForm({ nextBill, pending, onSubmit }: { nextBill: string | null; pending: boolean; onSubmit: (when: "now" | "period_end", reason: string, comment: string) => void }) {
  const [when, setWhen] = useState<"now" | "period_end">("period_end");
  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit(when, String(f.get("reason")), String(f.get("comment") ?? "")); }} className="space-y-3">
      <Field label="Reason"><Select name="reason" required defaultValue=""><option value="" disabled>Pick one</option>{CANCEL_REASONS.map((r) => <option key={r}>{r}</option>)}</Select></Field>
      <Field label="Comment (optional)"><Textarea name="comment" className="min-h-16" /></Field>
      <div className="grid grid-cols-2 gap-2">
        {(["period_end", "now"] as const).map((v) => (
          <button type="button" key={v} onClick={() => setWhen(v)} className={`h-11 rounded-lg border text-sm font-medium ${when === v ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>
            {v === "now" ? "Right now" : nextBill ? `End of period (${new Date(`${nextBill}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : "End of period"}
          </button>
        ))}
      </div>
      <Button variant="danger" size="lg" className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Cancel membership</Button>
    </form>
  );
}

export function ChangePlan({ membershipId, plans, onDone, preview = previewChangeAction, confirm = changePlanAction, allowNext = false }: {
  membershipId: string; plans: PlanLite[]; onDone: () => void; allowNext?: boolean;
  preview?: typeof previewChangeAction; confirm?: typeof changePlanAction;
}) {
  const [planId, setPlanId] = useState("");
  const [pv, setPv] = useState<null | { dueNowCents: number; creditCents?: number; newPriceCents: number; nextBillDate: string | null; prorationDate: number; planName: string; note?: string }>(null);
  const [res, setRes] = useState<R>(null);
  const [when, setWhen] = useState<"now" | "next">("now");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      {allowNext && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="When">
          {([["now", "Now (prorated)"], ["next", "At the next bill"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={when === k} onClick={() => setWhen(k)} className={`h-11 rounded-lg border text-sm font-medium ${when === k ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>{l}</button>
          ))}
        </div>
      )}
      <Field label="New plan">
        <Select value={planId} onChange={(e) => {
          const id = e.target.value; setPlanId(id); setPv(null); setRes(null);
          if (id) start(async () => { const r = await preview(membershipId, id); if (r.error) setRes(r); else setPv(r.data as typeof pv); });
        }}>
          <option value="">Pick a plan</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price_cents)}/{p.interval === "month" ? "mo" : p.interval === "week" ? "wk" : "yr"}</option>)}
        </Select>
      </Field>
      {pending && !pv && <p className="text-sm text-muted inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Working out the cost…</p>}
      {pv && (
        <div className="rounded-xl border border-line bg-bg p-4 space-y-1 text-sm">
          <p className="flex justify-between"><span>Charged today</span><span className="font-semibold">{money(when === "next" ? 0 : pv.dueNowCents)}</span></p>
          {when === "next" && <p className="text-muted">The new plan and price start at the next bill{pv.nextBillDate ? ` (${new Date(`${pv.nextBillDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : ""}. No charge or credit now.</p>}
          {when === "now" && !!pv.creditCents && <p className="flex justify-between text-emerald-700"><span>Credit toward next bill</span><span>{money(pv.creditCents)}</span></p>}
          <p className="flex justify-between text-muted"><span>Then each period</span><span>{money(pv.newPriceCents)}</span></p>
          {pv.note && <p className="text-muted">{pv.note}</p>}
        </div>
      )}
      <Button size="lg" className="w-full" disabled={!pv || pending} onClick={() => start(async () => { const r = await confirm(membershipId, planId, when === "next" ? -1 : pv!.prorationDate); setRes(r); if (!r.error) onDone(); })}>
        {pending && pv && <Loader2 size={16} className="animate-spin" />}{pv ? `Switch to ${pv.planName}` : "Confirm"}
      </Button>
      <Result state={res} />
    </div>
  );
}

export function SellPlan({ personId, plans, hasCard, stripeOn, label = "Sell a plan", defaultPlanId = "", size }: { personId: string; plans: PlanLite[]; hasCard: string | null; stripeOn: boolean; label?: string; defaultPlanId?: string; size?: "md" | "lg" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(defaultPlanId);
  const [method, setMethod] = useState<"card_on_file" | "new_card" | "cash" | "check" | "comp">(hasCard ? "card_on_file" : stripeOn ? "new_card" : "cash");
  const [res, setRes] = useState<R & { checkoutUrl?: string } | null>(null);
  const [pending, start] = useTransition();
  const plan = plans.find((p) => p.id === planId);
  const methods = [
    ...(stripeOn && hasCard ? [{ v: "card_on_file", l: `Card on file (${hasCard})` }] : []),
    ...(stripeOn ? [{ v: "new_card", l: "New card (opens checkout)" }] : []),
    { v: "cash", l: "Cash" }, { v: "check", l: "Check" }, { v: "comp", l: "Comp (free)" },
  ] as const;
  return (
    <>
      <Button size={size} onClick={() => { setRes(null); setOpen(true); }}><Plus size={16} />{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={label}>
        <div className="space-y-3">
          <Field label="Plan"><Select value={planId} onChange={(e) => setPlanId(e.target.value)}><option value="">Pick a plan</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price_cents)}{p.interval && p.interval !== "once" ? `/${p.interval}` : ""}</option>)}</Select></Field>
          <div>
            <p className="text-sm font-medium mb-2">Payment</p>
            <div className="grid gap-2">
              {methods.map((x) => (
                <button type="button" key={x.v} onClick={() => setMethod(x.v as typeof method)} className={`h-11 px-3 rounded-lg border text-sm text-left font-medium ${method === x.v ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>{x.l}</button>
              ))}
            </div>
            {!stripeOn && <p className="mt-2 text-sm text-muted" data-testid="cards-off">Card payments show up here once Stripe is connected in <a href="/admin/settings/connections" className="font-medium text-brand-strong underline-offset-2 hover:underline">Settings &gt; Connections</a>.</p>}
          </div>
          {res?.checkoutUrl ? (
            <div className="rounded-xl border border-line p-3 space-y-2">
              <p className="text-sm">Checkout is ready. Hand them the device, or send them the link.</p>
              <div className="flex gap-2">
                <a href={res.checkoutUrl} className="flex-1"><Button className="w-full">Open checkout</Button></a>
                <Button variant="outline" onClick={() => copyText(res.checkoutUrl!)}>Copy link</Button>
              </div>
            </div>
          ) : (
            <Button size="lg" className="w-full" disabled={!plan || pending} onClick={() => start(async () => {
              const r = await sellPlanAction(personId, planId, method);
              setRes(r);
              if (!r.error && !r.checkoutUrl) { setOpen(false); router.refresh(); }
            })}>
              {pending && <Loader2 size={16} className="animate-spin" />}
              {plan ? (method === "card_on_file" ? `Charge ${money(plan.price_cents)}` : method === "new_card" ? "Create checkout" : method === "comp" ? "Add for free" : `Record ${money(plan.price_cents)} ${method}`) : "Pick a plan"}
            </Button>
          )}
          {res?.error && <Result state={res} />}
        </div>
      </Dialog>
    </>
  );
}

const fmt = (d?: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return ymd(x); };
const firstOfNextMonth = () => { const x = new Date(); return ymd(new Date(Date.UTC(x.getFullYear(), x.getMonth() + 1, 1, 12))); };

function Go({ label, disabled, onClick, pending }: { label: string; disabled?: boolean; onClick: () => void; pending: boolean }) {
  return <Button size="lg" className="w-full" disabled={pending || disabled} onClick={onClick}>{pending && <Loader2 size={16} className="animate-spin" />}{label}</Button>;
}

type Tool = "move" | "extend" | "price" | "freeze" | "pack" | "end";

/**
 * Front desk billing tools for one membership: move the next bill date, give free days, set a member's own price,
 * change a freeze's end, adjust a pack's classes/expiry, or set a last day. Each one says what will happen first.
 */
function BillingTools({ m, pending, onRun }: { m: MembershipLite; pending: boolean; onRun: (fn: () => Promise<R>) => void }) {
  const recurring = !!m.next_bill_date || (m.status === "frozen" && m.classes_remaining == null && !m.end_date);
  const pack = m.classes_remaining != null || (!m.next_bill_date && !!m.end_date);
  const tools: { k: Tool; l: string; icon: React.ReactNode; show: boolean }[] = [
    { k: "move", l: "Move next bill date", icon: <CalendarClock size={16} />, show: !!m.next_bill_date && m.status !== "frozen" },
    { k: "extend", l: "Give free days", icon: <Gift size={16} />, show: (!!m.next_bill_date && m.status !== "frozen") || !!m.end_date },
    { k: "price", l: "Set their own price", icon: <Tag size={16} />, show: recurring && m.status !== "expired" },
    { k: "freeze", l: "Change freeze end", icon: <Snowflake size={16} />, show: m.status === "frozen" || !!m.freeze_end },
    { k: "pack", l: "Classes & expiry", icon: <Ticket size={16} />, show: pack },
    { k: "end", l: m.cancel_effective_date ? "Change the end date" : "Set an end date", icon: <CalendarX size={16} />, show: recurring && m.status !== "expired" },
  ];
  const shown = tools.filter((t) => t.show);
  const [tool, setTool] = useState<Tool>(shown[0]?.k ?? "extend");
  const [date, setDate] = useState("");
  const [days, setDays] = useState("7");
  const [price, setPrice] = useState(m.price_cents != null ? (m.price_cents / 100).toString() : "");
  const [delta, setDelta] = useState("0");
  const [expiry, setExpiry] = useState(m.end_date ?? "");
  const [reason, setReason] = useState("");
  const tomorrow = plusDays(ymd(new Date()), 1);
  const why = <Field label="Note (optional, saved in the history)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. injury, promo, staff rate" /></Field>;
  if (!shown.length) return <p className="text-sm text-muted">Nothing to adjust on this one.</p>;
  return (
    <div className="space-y-4" data-testid="billing-tools">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What to change">
        {shown.map((t) => (
          <button key={t.k} type="button" role="radio" aria-checked={tool === t.k} onClick={() => setTool(t.k)} data-tool={t.k}
            className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-sm font-medium ${tool === t.k ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>{t.icon}{t.l}</button>
        ))}
      </div>

      {tool === "move" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Next bill is <b className="text-ink">{fmt(m.next_bill_date)}</b>. Nothing is charged between now and the new date; after that they&apos;re billed every period from it.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDate(firstOfNextMonth())}>The 1st of next month</Button>
            {m.next_bill_date && <Button type="button" size="sm" variant="outline" onClick={() => setDate(plusDays(m.next_bill_date!, 7))}>1 week later</Button>}
          </div>
          <Field label="New next bill date"><Input type="date" min={tomorrow} value={date} onChange={(e) => setDate(e.target.value)} name="bill_date" /></Field>
          {why}
          <Go pending={pending} label={date ? `Move to ${fmt(date)}` : "Pick a date"} disabled={!date} onClick={() => onRun(() => moveBillDateAction(m.id, date, reason))} />
        </div>
      )}

      {tool === "extend" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">{m.next_bill_date && m.status !== "frozen" ? <>Pushes the next bill later for free: <b className="text-ink">{fmt(m.next_bill_date)}</b> becomes <b className="text-ink">{fmt(plusDays(m.next_bill_date, Number(days) || 0))}</b>.</> : <>Moves the end date: <b className="text-ink">{fmt(m.end_date)}</b> becomes <b className="text-ink">{fmt(plusDays(m.end_date!, Number(days) || 0))}</b>.</>}</p>
          <div className="flex flex-wrap gap-2">{[7, 14, 30].map((n) => <Button key={n} type="button" size="sm" variant={Number(days) === n ? "secondary" : "outline"} onClick={() => setDays(String(n))}>{n} days</Button>)}</div>
          <Field label="Free days"><Input type="number" inputMode="numeric" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} name="days" /></Field>
          {why}
          <Go pending={pending} label={`Add ${Number(days) || 0} free days`} disabled={!(Number(days) >= 1)} onClick={() => onRun(() => extendAction(m.id, Number(days), reason))} />
        </div>
      )}

      {tool === "price" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Their plan stays the same; only their price changes, starting at the next bill. {m.plan_price_cents != null && <>The plan&apos;s normal price is <b className="text-ink">{money(m.plan_price_cents)}</b>.</>}</p>
          <Field label="Their price each period ($)"><Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} name="price" /></Field>
          {m.plan_price_cents != null && m.price_cents !== m.plan_price_cents && <Button type="button" size="sm" variant="ghost" onClick={() => setPrice((m.plan_price_cents! / 100).toString())}>Back to the normal price</Button>}
          {why}
          <Go pending={pending} label={price.trim() ? `Set price to ${money(Math.round(Number(price.replace(/[^0-9.]/g, "")) * 100) || 0)}` : "Enter a price"} disabled={!price.trim()} onClick={() => onRun(() => customPriceAction(m.id, price, reason))} />
        </div>
      )}

      {tool === "freeze" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Frozen until <b className="text-ink">{fmt(m.frozen_until)}</b>. Billing restarts on the new end date.</p>
          <Field label="Freeze ends"><Input type="date" min={tomorrow} value={date} onChange={(e) => setDate(e.target.value)} name="freeze_end" /></Field>
          <Go pending={pending} label={date ? `End the freeze ${fmt(date)}` : "Pick a date"} disabled={!date} onClick={() => onRun(() => editFreezeAction(m.id, date))} />
        </div>
      )}

      {tool === "pack" && (
        <div className="space-y-3">
          {m.classes_remaining != null && (
            <Field label={`Add or remove classes (now ${m.classes_remaining} left)`}>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setDelta(String((Number(delta) || 0) - 1))} aria-label="One less">−</Button>
                <Input inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value)} className="w-20 text-center" name="classes_delta" />
                <Button type="button" variant="outline" onClick={() => setDelta(String((Number(delta) || 0) + 1))} aria-label="One more">+</Button>
                <span className="text-sm text-muted">= {Math.max(0, m.classes_remaining + (Number(delta) || 0))} left</span>
              </div>
            </Field>
          )}
          <Field label="Expires on (leave empty for no expiry)"><Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} name="expiry" /></Field>
          {why}
          <Go pending={pending} label="Save" onClick={() => onRun(() => adjustPackAction(m.id, Number(delta) || 0, expiry, reason))} />
        </div>
      )}

      {tool === "end" && (
        <div className="space-y-3">
          <p className="text-sm text-muted">The membership keeps billing until this day, then ends on its own (a commitment end, a move, a set number of months).{m.cancel_effective_date ? <> Right now it ends <b className="text-ink">{fmt(m.cancel_effective_date)}</b>.</> : null}</p>
          <div className="flex flex-wrap gap-2">{[3, 6, 12].map((n) => { const d = new Date(); d.setMonth(d.getMonth() + n); return <Button key={n} type="button" size="sm" variant="outline" onClick={() => setDate(ymd(d))}>{n} months from today</Button>; })}</div>
          <Field label="Last day"><Input type="date" min={tomorrow} value={date} onChange={(e) => setDate(e.target.value)} name="end_date" /></Field>
          <Go pending={pending} label={date ? `End on ${fmt(date)}` : "Pick a date"} disabled={!date} onClick={() => onRun(() => setEndDateAction(m.id, date))} />
          {m.cancel_effective_date && <Button type="button" variant="ghost" className="w-full" disabled={pending} onClick={() => onRun(() => setEndDateAction(m.id, ""))}>Remove the end date (keep going)</Button>}
        </div>
      )}
    </div>
  );
}
