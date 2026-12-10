"use client";
import { askText } from "@/components/confirm";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Field, Input, Select, Toggle } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { disconnect, reloadAccounts, saveXeroSettings, syncNow } from "./actions";

type R = { ok?: string; error?: string } | null;
type Account = { code: string; name: string; type: string; class: string };

/** A button that runs a server action and shows its answer underneath. */
export function RunButton({ which, label, variant = "outline", confirmText, testId }: { which: "sync" | "reload" | "disconnect"; label: string; variant?: "primary" | "outline" | "danger"; confirmText?: string; testId?: string }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const router = useRouter();
  const fn = { sync: syncNow, reload: reloadAccounts, disconnect }[which];
  return (
    <div className="space-y-1.5">
      <Button type="button" variant={variant} disabled={pending} data-testid={testId}
        onClick={async () => { if (confirmText && !(await askText(confirmText, label, which === "disconnect"))) return; start(async () => { setState(await fn()); router.refresh(); }); }}>
        {pending && <Loader2 size={16} className="animate-spin" />}{pending && which === "sync" ? "Sending to Xero…" : label}
      </Button>
      <Result state={state} />
    </div>
  );
}

const LINES: { key: string; label: string; hint: string; want: string[]; def: string }[] = [
  { key: "xero_sales_code", label: "Membership and class sales", hint: "Income", want: ["REVENUE", "SALES"], def: "4100" },
  { key: "xero_store_code", label: "Store sales (shirts, drinks, gear)", hint: "Income. Pick the same account as above to keep them together.", want: ["REVENUE", "SALES"], def: "" },
  { key: "xero_refunds_code", label: "Refunds", hint: "Income (a contra account) or an expense", want: ["REVENUE", "SALES"], def: "4300" },
  { key: "xero_fees_code", label: "Stripe fees", hint: "Expense", want: ["EXPENSE", "OVERHEADS", "DIRECTCOSTS"], def: "6040" },
  { key: "xero_clearing_code", label: "Stripe clearing", hint: "A current asset. Stripe payouts into your bank get matched to it.", want: ["CURRENT"], def: "1310" },
  { key: "xero_cash_code", label: "Cash and checks", hint: "A current asset. Cash deposits get matched to it.", want: ["CURRENT"], def: "1310" },
];

export function XeroSettingsForm({ rules, accounts, today }: { rules: Record<string, unknown>; accounts: Account[]; today: string }) {
  const [state, action] = useActionState(saveXeroSettings, null);
  const v = (k: string, d = "") => String(rules[k] ?? "") || d;
  const usable = accounts.filter((a) => a.type !== "BANK");
  return (
    <form action={action} className="space-y-5 px-5 pb-5">
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="First day to send" hint="Days before this are never sent. Up to a year back.">
          <Input type="date" name="xero_sync_from" defaultValue={v("xero_sync_from", today)} max={today} />
        </Field>
        <Field label="Journals arrive in Xero as">
          <Select name="xero_post_status" defaultValue={v("xero_post_status", "DRAFT")}>
            <option value="DRAFT">Drafts you approve in Xero</option>
            <option value="POSTED">Posted straight to the books</option>
          </Select>
        </Field>
      </div>
      <Toggle name="xero_auto_sync" defaultChecked={rules.xero_auto_sync !== false} label="Send automatically every night" hint="Around 4 AM, yesterday's money goes to Xero. Off: only when you press Sync now." />
      <fieldset className="space-y-3">
        <legend className="font-semibold text-sm">Which Xero account each line goes to</legend>
        <div className="grid sm:grid-cols-2 gap-3">
          {LINES.map((l) => {
            const cur = v(l.key, l.def || v("xero_sales_code", "4100"));
            const fits = (a: Account) => l.want.includes(a.type) || l.want.includes(a.class);
            const list = [...usable.filter(fits), ...usable.filter((a) => !fits(a))];
            return (
              <Field key={l.key} label={l.label} hint={l.hint}>
                {list.length ? (
                  <Select name={l.key} defaultValue={cur} data-account={l.key}>
                    {!list.some((a) => a.code === cur) && <option value={cur}>{cur} (not in Xero)</option>}
                    {list.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
                  </Select>
                ) : <Input name={l.key} defaultValue={cur} data-account={l.key} />}
              </Field>
            );
          })}
          <Field label="Tax rate name" hint="Only used in the CSV download"><Input name="xero_tax_rate" defaultValue={v("xero_tax_rate", "Tax Exempt")} /></Field>
        </div>
      </fieldset>
      <div className="flex items-center gap-3 flex-wrap"><SubmitButton>Save</SubmitButton><Result state={state} /></div>
    </form>
  );
}
