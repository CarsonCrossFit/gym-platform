"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Field, Input, Select, Toggle, Textarea } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { savePlan, savePlatformSettings } from "@/lib/platform-actions";
import { FEATURES } from "@/lib/plan";

type R = { ok?: string; error?: string } | null;

/** Form that keeps what you typed after saving (React 19 resets action forms). */
function useSubmit(action: (s: R, fd: FormData) => Promise<R>) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const router = useRouter();
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => { setState(await action(null, fd)); router.refresh(); });
  };
  return { pending, state, onSubmit };
}

export type PlanRow = { key: string; name: string; tagline: string; price_month_cents: number; price_year_cents: number; member_limit: number | null; staff_limit: number | null; location_limit: number; sms_included: number; features: string[]; is_public: boolean; sort: number };

export function PlanForm({ plan, isNew }: { plan: PlanRow; isNew?: boolean }) {
  const f = useSubmit(savePlan);
  return (
    <form onSubmit={f.onSubmit} className="space-y-4" data-testid="plan-form" data-plan={plan.key}>
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Name"><Input name="name" defaultValue={plan.name} required maxLength={40} /></Field>
        <Field label="Short code" hint={isNew ? "Lowercase, no spaces. Can't be changed later." : "Can't be changed."}><Input name="key" defaultValue={plan.key} readOnly={!isNew} required pattern="[a-z0-9_]{2,30}" /></Field>
        <Field label="Order on the page"><Input name="sort" type="number" defaultValue={plan.sort} /></Field>
      </div>
      <Field label="One-line pitch"><Input name="tagline" defaultValue={plan.tagline} maxLength={120} /></Field>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Field label="Monthly price ($)"><Input name="price_month" inputMode="decimal" defaultValue={(plan.price_month_cents / 100).toString()} /></Field>
        <Field label="Yearly price ($)"><Input name="price_year" inputMode="decimal" defaultValue={(plan.price_year_cents / 100).toString()} /></Field>
        <Field label="Member limit" hint="Empty = no limit"><Input name="member_limit" type="number" min={1} defaultValue={plan.member_limit ?? ""} /></Field>
        <Field label="Staff limit" hint="Empty = no limit"><Input name="staff_limit" type="number" min={1} defaultValue={plan.staff_limit ?? ""} /></Field>
        <Field label="Locations"><Input name="location_limit" type="number" min={1} defaultValue={plan.location_limit} /></Field>
        <Field label="Texts included / mo"><Input name="sms_included" type="number" min={0} defaultValue={plan.sms_included} /></Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium mb-1">Features in this plan</legend>
        <div className="grid sm:grid-cols-2 gap-x-6">
          {FEATURES.map((x) => <Toggle key={x.key} name={`f_${x.key}`} defaultChecked={plan.features.includes(x.key)} label={x.label} />)}
        </div>
      </fieldset>
      <Toggle name="is_public" defaultChecked={plan.is_public} label="Show on the pricing page and to gyms choosing a plan" hint="Turn off to keep a plan for special deals only." />
      <div className="flex items-center gap-3">
        <Button type="submit" variant={isNew ? "primary" : "secondary"} disabled={f.pending}>{f.pending && <Loader2 size={14} className="animate-spin" />}{isNew ? "Add plan" : "Save plan"}</Button>
        <Result state={f.state} />
      </div>
    </form>
  );
}

export type PlatformSettings = { signups_open: boolean; trial_days: number; default_plan: string; banner: string | null; banner_until: string | null; support_email: string | null; platform_fee_bps: number; grace_days: number;
  product_name: string | null; legal_name: string | null; legal_state: string; legal_reviewed: boolean; legal_updated: string };

export function SettingsForm({ s, plans }: { s: PlatformSettings; plans: { key: string; name: string }[] }) {
  const f = useSubmit(savePlatformSettings);
  return (
    <form onSubmit={f.onSubmit} className="space-y-4" data-testid="platform-settings">
      <Toggle name="signups_open" defaultChecked={s.signups_open} label="Let new gyms sign up on their own" hint="Opens the public 'Start your free trial' page. Leave off until you're ready to sell." />
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Field label="Free trial length (days)"><Input name="trial_days" type="number" min={0} max={90} defaultValue={s.trial_days} /></Field>
        <Field label="Plan new gyms try"><Select name="default_plan" defaultValue={s.default_plan}>{plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
        <Field label="Support email" hint="Shown to gyms when they need help"><Input name="support_email" type="email" defaultValue={s.support_email ?? ""} /></Field>
        <Field label="Days to fix a failed payment" hint="After this many days unpaid, the gym's office screens go look-only. Members are never affected.">
          <Input name="grace_days" type="number" min={0} max={60} defaultValue={s.grace_days ?? 14} />
        </Field>
        <Field label="Your cut of member payments (%)" hint="Only for gyms with their own Stripe. 0 = none. Stripe adds its own card fee on top.">
          <Input name="platform_fee" inputMode="decimal" defaultValue={((s.platform_fee_bps ?? 0) / 100).toString()} />
        </Field>
      </div>
      <Field label="Notice for every gym (optional)" hint="Shows at the top of every gym's staff screens, e.g. planned maintenance. Leave empty for none.">
        <Textarea name="banner" rows={2} maxLength={280} defaultValue={s.banner ?? ""} />
      </Field>
      <Field label="Show the notice until (optional)"><Input name="banner_until" type="date" defaultValue={s.banner_until ? s.banner_until.slice(0, 10) : ""} className="w-48" /></Field>
      <fieldset className="border-t border-line pt-4 space-y-3">
        <legend className="text-sm font-semibold pr-2">Product page, terms and privacy</legend>
        <p className="text-sm text-muted">Shown on the <a href="/software" target="_blank" className="underline">product page</a>, the <a href="/terms" target="_blank" className="underline">terms</a> and the <a href="/privacy" target="_blank" className="underline">privacy policy</a>.</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Product name" hint="Until you pick one: Gym Platform"><Input name="product_name" maxLength={40} defaultValue={s.product_name ?? ""} placeholder="e.g. Barpath" /></Field>
          <Field label="Company name in the terms" hint="Your business's legal name, e.g. ... LLC"><Input name="legal_name" maxLength={120} defaultValue={s.legal_name ?? ""} /></Field>
          <Field label="State whose law applies"><Input name="legal_state" maxLength={40} defaultValue={s.legal_state ?? "California"} /></Field>
          <Field label="Terms last updated"><Input name="legal_updated" type="date" defaultValue={s.legal_updated ?? ""} /></Field>
        </div>
        <Toggle name="legal_reviewed" defaultChecked={s.legal_reviewed} label="A lawyer has read the terms and privacy policy" hint="Until this is on, both pages say they're a draft. Turn it on before opening sign-ups." />
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={f.pending}>{f.pending && <Loader2 size={14} className="animate-spin" />}Save settings</Button>
        <Result state={f.state} />
      </div>
    </form>
  );
}
