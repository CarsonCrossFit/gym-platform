"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { grantSupport, revokeSupport } from "@/lib/account-actions";

type R = { ok?: string; error?: string } | null;

export function SupportAccess({ open, until }: { open: boolean; until: string | null }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const [days, setDays] = useState("1");
  const [reason, setReason] = useState("");
  const router = useRouter();
  const run = (fn: () => Promise<R>) => start(async () => { setState(await fn()); router.refresh(); });
  if (open)
    return (
      <div className="space-y-2" data-testid="support-open">
        <p className="text-sm">Support can look at your gym (look-only) until <b>{until}</b>.</p>
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(revokeSupport)} data-testid="support-revoke">
          {pending && <Loader2 size={14} className="animate-spin" />}Turn off now
        </Button>
        <Result state={state} />
      </div>
    );
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => grantSupport(Number(days), reason)); }}>
      <Field label="For how long">
        <Select value={days} onChange={(e) => setDays(e.target.value)} aria-label="For how long">
          <option value="1">24 hours</option>
          <option value="3">3 days</option>
          <option value="7">7 days</option>
        </Select>
      </Field>
      <Field label="What do you need help with? (optional)" className="flex-1 min-w-56">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} placeholder="e.g. Billing for one member looks wrong" />
      </Field>
      <Button type="submit" disabled={pending} data-testid="support-grant">{pending && <Loader2 size={14} className="animate-spin" />}Let support look</Button>
      <div className="basis-full"><Result state={state} /></div>
    </form>
  );
}
