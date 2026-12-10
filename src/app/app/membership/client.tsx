"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Textarea } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { FreezeForm, ChangePlan, type PlanLite } from "@/app/admin/people/[id]/membership-actions";
import { CANCEL_REASONS, saveOfferFor } from "@/lib/billing-rules";
import { memberFreeze, memberEndFreeze, memberCancel, memberUndoCancel, memberPreviewChange, memberChangePlan, memberUpdateCard } from "./actions";
import { Snowflake, ArrowLeftRight, XCircle, Loader2, X, Sun } from "lucide-react";

type R = { error?: string; ok?: string } | null;
type M = { id: string; status: string; next_bill_date: string | null; cancel_effective_date: string | null; plan_name: string; price_cents: number | null };

/** Bottom sheet: big, thumb-reachable, closes on backdrop tap. */
function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-surface rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="h-10 w-10 grid place-items-center -mr-2 text-muted" aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function MemberMembershipActions({ m, plans, maxWeeks }: { m: M; plans: PlanLite[]; maxWeeks: number }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "freeze" | "change" | "cancel">(null);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const done = (r: R) => { setRes(r); if (r && !r.error) { setOpen(null); router.refresh(); } };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {m.status === "frozen"
          ? <Button variant="outline" size="lg" disabled={pending} onClick={() => start(async () => done(await memberEndFreeze(m.id)))}><Sun size={18} />Unfreeze</Button>
          : !m.cancel_effective_date && <Button variant="outline" size="lg" onClick={() => { setRes(null); setOpen("freeze"); }}><Snowflake size={18} />Freeze</Button>}
        {!m.cancel_effective_date && plans.length > 0 && <Button variant="outline" size="lg" onClick={() => { setRes(null); setOpen("change"); }}><ArrowLeftRight size={18} />Change plan</Button>}
      </div>
      {m.cancel_effective_date
        ? <Button variant="outline" size="lg" className="w-full" disabled={pending} onClick={() => start(async () => done(await memberUndoCancel(m.id)))}>Keep my membership</Button>
        : <button onClick={() => { setRes(null); setReason(""); setOpen("cancel"); }} className="w-full h-11 text-sm font-medium text-muted inline-flex items-center justify-center gap-1.5"><XCircle size={16} />Cancel membership</button>}
      <Result state={res} />

      <Sheet open={open === "freeze"} onClose={() => setOpen(null)} title="Freeze membership">
        <FreezeForm compact maxWeeks={maxWeeks} nextBill={m.next_bill_date} pending={pending}
          onSubmit={(s, w) => start(async () => done(await memberFreeze(m.id, s, w)))} />
        <div className="mt-2"><Result state={res} /></div>
      </Sheet>

      <Sheet open={open === "change"} onClose={() => setOpen(null)} title="Change plan">
        <ChangePlan membershipId={m.id} plans={plans} preview={memberPreviewChange} confirm={memberChangePlan} onDone={() => { setOpen(null); setRes({ ok: "Plan changed." }); router.refresh(); }} />
      </Sheet>

      <Sheet open={open === "cancel"} onClose={() => setOpen(null)} title="Cancel membership">
        {!reason ? (
          <div className="space-y-2">
            <p className="text-sm text-muted mb-1">Sorry to see you go. What&apos;s the main reason?</p>
            {CANCEL_REASONS.map((r) => (
              <button key={r} onClick={() => setReason(r)} className="w-full h-12 px-4 rounded-lg border border-line text-left font-medium active:bg-bg">{r}</button>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-brand-soft p-4">
              {saveOfferFor(reason) === "freeze" ? (
                <>
                  <p className="font-semibold">Need a break instead?</p>
                  <p className="text-sm mt-1">Freeze for up to {maxWeeks} weeks. No charge while you&apos;re away and you keep your rate.</p>
                  <Button className="mt-3 w-full" size="lg" onClick={() => setOpen("freeze")}><Snowflake size={18} />Freeze instead</Button>
                </>
              ) : (
                <>
                  <p className="font-semibold">Want a smaller plan?</p>
                  <p className="text-sm mt-1">Switch to a plan with fewer classes for less each month.</p>
                  <Button className="mt-3 w-full" size="lg" onClick={() => setOpen(plans.length ? "change" : "freeze")}>{plans.length ? <><ArrowLeftRight size={18} />See smaller plans</> : <><Snowflake size={18} />Freeze instead</>}</Button>
                </>
              )}
            </div>
            <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Anything we could do better? (optional)" className="min-h-16" />
            <Button variant="danger" size="lg" className="w-full" disabled={pending} onClick={() => start(async () => done(await memberCancel(m.id, reason, comment)))}>
              {pending && <Loader2 size={16} className="animate-spin" />}No thanks, cancel
            </Button>
            <p className="text-xs text-muted text-center">You can keep coming until your paid period ends{m.next_bill_date ? ` (${new Date(`${m.next_bill_date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : ""}. No more charges after that.</p>
            <Result state={res} />
          </div>
        )}
      </Sheet>
    </div>
  );
}

export function UpdateCard() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<R>(null);
  return (
    <>
      <Button variant="outline" className="w-full" size="lg" disabled={pending} onClick={() => start(async () => { const r = await memberUpdateCard(); if (r.url) window.location.href = r.url; else setRes(r); })}>
        {pending && <Loader2 size={16} className="animate-spin" />}Update card
      </Button>
      <Result state={res} />
    </>
  );
}
