"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input } from "@/components/ui";
import { Dialog } from "@/components/dialog";
import { Result } from "@/components/form-bits";
import { money } from "@/lib/utils";
import { refundAction, creditAction, updateCardLinkForPerson } from "@/app/admin/billing/actions";
import { Loader2 } from "lucide-react";

type R = { error?: string; ok?: string } | null;

export function PaymentRowActions({ paymentId, maxCents }: { paymentId: string; maxCents: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button onClick={() => { setRes(null); setOpen(true); }} className="text-sm font-medium text-muted hover:text-ink">Refund</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Refund payment">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          start(async () => { const r = await refundAction(paymentId, String(f.get("amount")), String(f.get("reason"))); setRes(r); if (!r.error) { setOpen(false); router.refresh(); } });
        }}>
          <Field label={`Amount ($), up to ${money(maxCents)}`}><Input name="amount" inputMode="decimal" defaultValue={(maxCents / 100).toFixed(2)} required /></Field>
          <Field label="Reason (saved in the audit log)"><Input name="reason" required placeholder="Charged twice, goodwill..." /></Field>
          <p className="text-xs text-muted">Refunds go back to the original card and usually show up in 5 to 10 days. This can&apos;t be undone.</p>
          <Button variant="danger" size="lg" className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Refund</Button>
          <Result state={res} />
        </form>
      </Dialog>
    </>
  );
}

export function CreditButton({ personId }: { personId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setRes(null); setOpen(true); }}>Add credit</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add account credit">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          start(async () => { const r = await creditAction(personId, String(f.get("amount")), String(f.get("reason"))); setRes(r); if (!r.error) { setOpen(false); router.refresh(); } });
        }}>
          <Field label="Amount ($)"><Input name="amount" inputMode="decimal" required /></Field>
          <Field label="Reason"><Input name="reason" required placeholder="Gym closed for a week, referral reward..." /></Field>
          <Button size="lg" className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Add credit</Button>
          <Result state={res} />
        </form>
      </Dialog>
    </>
  );
}

export function UpdateCardButton({ personId }: { personId: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<R>(null);
  return (
    <div className="space-y-1">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
        const r = await updateCardLinkForPerson(personId);
        if (r.url) window.location.href = r.url; else setRes(r);
      })}>{pending && <Loader2 size={14} className="animate-spin" />}Add or update card</Button>
      <Result state={res} />
    </div>
  );
}
