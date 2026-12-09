"use client";
import { useActionState } from "react";
import { Button, Field, Input, Select, Textarea, Toggle } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/types";
import type { Person } from "@/lib/types";
import { Loader2, Check } from "lucide-react";

type Action = (s: { error?: string; ok?: string } | null, fd: FormData) => Promise<{ error?: string; ok?: string } | null>;

export function PersonForm({ action, person, submitLabel = "Save" }: { action: Action; person?: Partial<Person>; submitLabel?: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  const p = person ?? {};
  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="_consent" value="1" />
      <section className="grid sm:grid-cols-2 gap-4">
        <Field label="First name"><Input name="first_name" defaultValue={p.first_name ?? ""} required autoComplete="off" /></Field>
        <Field label="Last name"><Input name="last_name" defaultValue={p.last_name ?? ""} autoComplete="off" /></Field>
        <Field label="Goes by" hint="Optional nickname shown in the apps"><Input name="preferred_name" defaultValue={p.preferred_name ?? ""} /></Field>
        <Field label="Status">
          <Select name="status" defaultValue={p.status ?? "lead"}>
            {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Email"><Input type="email" name="email" defaultValue={p.email ?? ""} autoComplete="off" /></Field>
        <Field label="Mobile phone"><Input type="tel" name="phone" defaultValue={p.phone ?? ""} autoComplete="off" /></Field>
        <Field label="Birthday"><Input type="date" name="birthday" defaultValue={p.birthday ?? ""} /></Field>
        <Field label="Tags" hint="Comma separated, e.g. competitor, early bird"><Input name="tags" defaultValue={(p.tags ?? []).join(", ")} /></Field>
      </section>

      <details className="group rounded-xl border border-line" open={!person}>
        <summary className="cursor-pointer select-none px-4 py-3 font-medium text-sm">Emergency contact, address and health</summary>
        <div className="grid sm:grid-cols-2 gap-4 p-4 pt-0">
          <Field label="Emergency contact name"><Input name="emergency_name" defaultValue={p.emergency_name ?? ""} /></Field>
          <Field label="Emergency contact phone"><Input type="tel" name="emergency_phone" defaultValue={p.emergency_phone ?? ""} /></Field>
          <Field label="Relationship"><Input name="emergency_relation" defaultValue={p.emergency_relation ?? ""} placeholder="Spouse, parent…" /></Field>
          <Field label="How did they hear about us?"><Input name="source" defaultValue={p.source ?? ""} placeholder="Referral, Google, Instagram…" /></Field>
          <Field label="Street address" className="sm:col-span-2"><Input name="address_line1" defaultValue={p.address_line1 ?? ""} /></Field>
          <Field label="City"><Input name="city" defaultValue={p.city ?? ""} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="State"><Input name="state" defaultValue={p.state ?? ""} /></Field>
            <Field label="ZIP"><Input name="postal_code" defaultValue={p.postal_code ?? ""} /></Field>
          </div>
          <Field label="Injury or health note (coaches see this)" className="sm:col-span-2"><Textarea name="injury_note" defaultValue={p.injury_note ?? ""} rows={2} /></Field>
        </div>
      </details>

      <section className="rounded-xl border border-line p-4 space-y-2">
        <p className="text-sm font-medium">Messaging consent</p>
        <p className="text-xs text-muted -mt-1">Only turn these on if the person agreed. We record the date and that staff entered it.</p>
        <Toggle name="email_opt_in" defaultChecked={p.email_opt_in} label="OK to email (marketing and updates)" />
        <Toggle name="sms_opt_in" defaultChecked={p.sms_opt_in} label="OK to text" />
      </section>

      <div className="flex items-center gap-3 sticky bottom-0 bg-surface/90 backdrop-blur py-3 -mx-5 px-5 border-t border-line sm:static sm:border-0 sm:p-0 sm:m-0 sm:bg-transparent">
        <Button size="lg" disabled={pending}>{pending ? <Loader2 size={18} className="animate-spin" /> : null}{submitLabel}</Button>
        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state?.ok && !pending && <p className="text-sm text-emerald-700 inline-flex items-center gap-1"><Check size={16} />{state.ok}</p>}
      </div>
    </form>
  );
}
