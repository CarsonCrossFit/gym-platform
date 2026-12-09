"use client";
import { useActionState, useState, useTransition } from "react";
import { Button, Toggle } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import type { Rules } from "@/lib/types";
import { cancelOrder, pickup, saveStoreSettings, billTabsNow } from "./actions";
import { Loader2 } from "lucide-react";

export function OrderActions({ id, status, method, stripe }: { id: string; status: string; method: string | null; stripe: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [confirm, setConfirm] = useState<null | "refund" | "cancel">(null);
  const run = (f: () => Promise<{ error?: string; ok?: string }>) => start(async () => { setMsg(await f()); setConfirm(null); });
  const paid = ["paid", "preorder"].includes(status);
  const canPickup = ["pickup", "preorder"].includes(status);
  const canCancel = ["tab", "pickup", "awaiting_payment"].includes(status);
  const cardNoStripe = paid && ["card_on_file", "new_card"].includes(method ?? "") && !stripe;
  return (
    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
      {canPickup && status === "pickup" && <Button size="sm" disabled={pending} onClick={() => run(() => pickup(id, "cash"))}>Paid cash & picked up</Button>}
      {canPickup && status === "pickup" && <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => pickup(id, "terminal"))}>Card reader & picked up</Button>}
      {canPickup && status === "preorder" && <Button size="sm" disabled={pending} onClick={() => run(() => pickup(id))}>Picked up</Button>}
      {paid && !confirm && <Button size="sm" variant="ghost" disabled={pending || cardNoStripe} onClick={() => setConfirm("refund")}>Refund</Button>}
      {canCancel && !confirm && <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm("cancel")}>Cancel</Button>}
      {confirm && (
        <>
          <span className="text-sm">{confirm === "refund" ? "Refund and put stock back?" : "Cancel and put stock back?"}</span>
          <Button size="sm" variant="danger" disabled={pending} onClick={() => run(() => cancelOrder(id, confirm === "refund"))}>{pending ? <Loader2 size={14} className="animate-spin" /> : "Yes"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>No</Button>
        </>
      )}
      {msg && <div className="w-full"><Result state={msg} /></div>}
    </div>
  );
}

export function StoreSettingsForm({ rules }: { rules: Rules }) {
  const [state, action] = useActionState(saveStoreSettings, null);
  return (
    <form action={action} className="px-5 pb-5 space-y-3">
      <Toggle name="store_app_enabled" defaultChecked={rules.store_app_enabled !== false} label="Store in the member app" hint="Members can order and pay at pickup, or put drinks and snacks on their account." />
      <Toggle name="store_tab_enabled" defaultChecked={rules.store_tab_enabled !== false} label="Allow charging to an account" hint="For items marked 'Can be charged to their account'. Billed on the 1st of each month." />
      <Result state={state} />
      <SubmitButton>Save</SubmitButton>
    </form>
  );
}

export function BillTabsButton({ disabled }: { disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  return (
    <div className="space-y-2">
      <Button variant="outline" disabled={disabled || pending} onClick={() => start(async () => setMsg(await billTabsNow()))}>{pending && <Loader2 size={14} className="animate-spin" />}Bill all tabs now</Button>
      <Result state={msg} />
    </div>
  );
}
