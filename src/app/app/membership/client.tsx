"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sheet } from "@/components/sheet";
import { Button, Textarea, buttonClass } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { FreezeForm, ChangePlan, type PlanLite } from "@/app/admin/people/[id]/membership-actions";
import type { FreezeAllowance } from "@/lib/billing-rules";
import { CANCEL_REASONS, saveOfferFor } from "@/lib/billing-rules";
import { memberFreeze, memberEndFreeze, memberCancel, memberUndoCancel, memberPreviewChange, memberChangePlan, memberUpdateCard } from "./actions";
import { Snowflake, ArrowLeftRight, XCircle, Loader2, Sun, Star } from "lucide-react";

type R = { error?: string; ok?: string } | null;
type M = { id: string; status: string; next_bill_date: string | null; cancel_effective_date: string | null; plan_name: string; price_cents: number | null };

export function MemberMembershipActions({ m, plans, maxWeeks, opening, allowance, reviewUrl, gymName }: { m: M; plans: PlanLite[]; maxWeeks: number; opening?: string; allowance?: FreezeAllowance; reviewUrl?: string | null; gymName?: string }) {
  const router = useRouter();
  // Me > Membership chips open the right sheet straight away (?do=change / ?do=freeze)
  const first = opening === "change" && plans.length && !m.cancel_effective_date ? "change" : opening === "freeze" && m.status === "active" && !m.cancel_effective_date && allowance?.left !== 0 ? "freeze" : null;
  // none left this year: the button says why when tapped (and when the next one opens)
  const noneLeft = allowance?.left === 0
    ? `You've used ${allowance.perYear === 1 ? "your freeze" : `all ${allowance.perYear} freezes`} for this year.${allowance.nextOpens ? ` The next one opens ${new Date(`${allowance.nextOpens}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.` : ""} Talk to the front desk if you need more.`
    : undefined;
  const [open, setOpen] = useState<null | "freeze" | "change" | "cancel" | "thanks">(first);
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
          : !m.cancel_effective_date && <Button variant="outline" size="lg" disabled={!!noneLeft} title={noneLeft} data-testid="member-freeze" onClick={() => { setRes(null); setOpen("freeze"); }}><Snowflake size={18} />Freeze</Button>}
        {!m.cancel_effective_date && plans.length > 0 && <Button variant="outline" size="lg" onClick={() => { setRes(null); setOpen("change"); }}><ArrowLeftRight size={18} />Change plan</Button>}
      </div>
      {m.cancel_effective_date
        ? <Button variant="outline" size="lg" className="w-full" disabled={pending} onClick={() => start(async () => done(await memberUndoCancel(m.id)))}>Keep my membership</Button>
        : <button onClick={() => { setRes(null); setReason(""); setOpen("cancel"); }} className="w-full h-11 text-sm font-medium text-muted inline-flex items-center justify-center gap-1.5"><XCircle size={16} />Cancel membership</button>}
      <Result state={res} />

      <Sheet open={open === "freeze"} onClose={() => setOpen(null)} title="Freeze membership">
        {allowance && <p className="text-sm text-muted mb-3" data-testid="freeze-allowance">You have <b className="text-ink">{allowance.left} of {allowance.perYear}</b> freeze{allowance.perYear === 1 ? "" : "s"} left this year{allowance.feeCents ? `. A ${(allowance.feeCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} freeze fee applies.` : "."}</p>}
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
              {saveOfferFor(reason) === "freeze" && !noneLeft ? (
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
            <Button variant="danger" size="lg" className="w-full" disabled={pending} onClick={() => start(async () => { const r = await memberCancel(m.id, reason, comment); setRes(r); if (r && !r.error) { setOpen("thanks"); router.refresh(); } })}>
              {pending && <Loader2 size={16} className="animate-spin" />}No thanks, cancel
            </Button>
            <p className="text-xs text-muted text-center">You can keep coming until your paid period ends{m.next_bill_date ? ` (${new Date(`${m.next_bill_date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : ""}. No more charges after that.</p>
            <Result state={res} />
          </div>
        )}
      </Sheet>
      {/* after cancelling: thank them, and ask for a review while it's on their mind */}
      <Sheet open={open === "thanks"} onClose={() => setOpen(null)} title="You're all set">
        <div className="space-y-3" data-testid="cancel-thanks">
          <p className="text-sm">{res && "ok" in res && res.ok ? res.ok : "Your membership is cancelled."}</p>
          <p className="font-semibold">Thanks for training with us{gymName ? ` at ${gymName}` : ""}.</p>
          {reviewUrl ? (
            <>
              <p className="text-sm text-muted">If you have a minute, a Google review about your time here helps a small gym a lot.</p>
              <a href={reviewUrl} target="_blank" rel="noopener noreferrer" data-testid="review-link" className={buttonClass("primary", "lg", "w-full")}><Star size={18} />Leave a review</a>
            </>
          ) : null}
          <Button variant="ghost" size="lg" className="w-full" onClick={() => setOpen(null)}>{reviewUrl ? "Not now" : "Close"}</Button>
        </div>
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
