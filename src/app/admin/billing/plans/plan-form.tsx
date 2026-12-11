"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, Field, Input, Select, Textarea, Toggle } from "@/components/ui";
import { SubmitButton, FormActions } from "@/components/form-bits";
import { PLAN_KINDS, intervalLabel } from "@/lib/billing-rules";
import { savePlan } from "../actions";
import type { Program } from "@/lib/types";

export type PlanFormValues = {
  id?: string; name?: string; kind?: string; price_cents?: number; interval?: string | null; description?: string | null;
  signup_fee_cents?: number; sessions_per_week?: number | null; pack_size?: number | null; pack_expires_days?: number | null;
  contract_months?: number | null; sibling_discount_pct?: number; allowed_programs?: string[]; visible_online?: boolean; is_active?: boolean;
};

const d = (c?: number | null) => (c ? (c / 100).toFixed(2).replace(/\.00$/, "") : "");

export function PlanForm({ plan, programs }: { plan?: PlanFormValues; programs: Program[] }) {
  const router = useRouter();
  const [state, action] = useActionState(savePlan, null);
  const [kind, setKind] = useState(plan?.kind ?? "recurring");
  const [price, setPrice] = useState(d(plan?.price_cents));
  const [interval, setInterval] = useState(plan?.interval && plan.interval !== "once" ? plan.interval : "month");
  const [name, setName] = useState(plan?.name ?? "");
  const recurring = PLAN_KINDS.find((k) => k.value === kind)?.recurring ?? true;

  useEffect(() => {
    if (state?.ok && !plan?.id && state.id) router.replace(`/admin/billing/plans/${state.id}?saved=1`);
  }, [state, plan?.id, router]);

  return (
    <form action={action} className="grid lg:grid-cols-[1fr_300px] gap-6 items-start">
      {plan?.id && <input type="hidden" name="id" value={plan.id} />}
      <Card className="p-5 space-y-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Plan name"><Input name="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 3x per week" /></Field>
          <Field label="Type">
            <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {PLAN_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </Select>
          </Field>
          <Field label="Price ($)"><Input name="price" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} placeholder="159" /></Field>
          {recurring ? (
            <Field label="Bills every">
              <Select name="interval" value={interval} onChange={(e) => setInterval(e.target.value)}>
                <option value="week">Week</option><option value="month">Month</option><option value="year">Year</option>
              </Select>
            </Field>
          ) : (
            <Field label="Expires after (days)" hint="Leave blank to never expire."><Input name="pack_expires_days" inputMode="numeric" defaultValue={plan?.pack_expires_days ?? ""} placeholder="90" /></Field>
          )}
          {kind === "per_week" && <Field label="Classes per week"><Input name="sessions_per_week" inputMode="numeric" required defaultValue={plan?.sessions_per_week ?? 3} /></Field>}
          {kind === "pack" && <Field label="Classes in the pack"><Input name="pack_size" inputMode="numeric" required defaultValue={plan?.pack_size ?? 10} /></Field>}
          <Field label="Sign-up fee ($)" hint="Charged once with the first payment."><Input name="signup_fee" inputMode="decimal" defaultValue={d(plan?.signup_fee_cents)} placeholder="0" /></Field>
          {recurring && <Field label="Commitment (months)" hint="Shown to members. Blank = month to month."><Input name="contract_months" inputMode="numeric" defaultValue={plan?.contract_months ?? ""} /></Field>}
          <Field label="Sibling discount (%)" hint="Applied when a brother or sister is already on this plan."><Input name="sibling_discount_pct" inputMode="numeric" defaultValue={plan?.sibling_discount_pct || ""} placeholder="0" /></Field>
        </div>
        <Field label="Description" hint="Shown on the online join page."><Textarea name="description" defaultValue={plan?.description ?? ""} placeholder="Up to 3 CrossFit classes a week, plus open gym." /></Field>
        <div>
          <p className="text-sm font-medium">Programs this plan covers</p>
          <p className="text-sm text-muted mb-2">Members can only book these classes and see these workouts. Leave all off to cover every program except Recovery and PT.</p>
          <div className="flex flex-wrap gap-2">
            {programs.filter((p) => p.enabled).map((p) => (
              <label key={p.key} className="cursor-pointer">
                <input type="checkbox" name="programs" value={p.key} defaultChecked={plan?.allowed_programs ? plan.allowed_programs.includes(p.key) : ["crossfit", "open_gym"].includes(p.key)} className="peer sr-only" />
                <span className="inline-flex h-10 items-center rounded-full border border-line px-4 text-sm peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:text-brand-strong peer-focus-visible:ring-2 peer-focus-visible:ring-brand">{p.name}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-2 border-t border-line pt-4">
          <Toggle name="visible_online" defaultChecked={plan?.visible_online ?? true} label="Show on the online join page" hint="Off = staff can still sell it at the desk." />
          {plan?.id && <Toggle name="is_active" defaultChecked={plan?.is_active ?? true} label="Active" hint="Archive to stop selling it. Current members keep it." />}
          {!plan?.id && <input type="hidden" name="is_active" value="on" />}
        </div>
        <FormActions state={state}>
          <SubmitButton>{plan?.id ? "Save changes" : "Create plan"}</SubmitButton>
        </FormActions>
      </Card>
      <div className="lg:sticky lg:top-6 space-y-2">
        <p className="text-xs font-medium text-muted">How members see it</p>
        <Card className="p-5">
          <p className="font-semibold">{name || "Plan name"}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight">${price || "0"}<span className="text-sm font-normal text-muted">{recurring ? intervalLabel(interval) : ""}</span></p>
          <div className="mt-4 h-11 rounded-xl bg-brand text-[color:var(--brand-fg)] grid place-items-center font-semibold">Join now</div>
        </Card>
      </div>
    </form>
  );
}
