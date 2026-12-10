"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Card, Field, Input, Select, Toggle } from "@/components/ui";
import { TIME_ZONES, suggestPlan } from "@/lib/signup";
import { money } from "@/lib/utils";
import { startGym } from "./actions";

/** Start on the browser's own time zone when it's one we list (once, without a re-render). */
function pickLocalZone(el: HTMLSelectElement | null) {
  if (!el || el.dataset.picked) return;
  el.dataset.picked = "1";
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (TIME_ZONES.some((z) => z.value === local)) el.value = local;
}

type R = { error?: string; ok?: string; url?: string } | null;
type Plan = { key: string; name: string; price_month_cents: number; member_limit: number | null };

export function StartForm({ byAdmin, trialDays, plans }: { byAdmin?: boolean; trialDays: number; plans: Plan[] }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const [members, setMembers] = useState("");
  const router = useRouter();
  const n = Number(members);
  const plan = members && n >= 0 ? plans.find((p) => p.key === suggestPlan(n)) : null;

  return (
    <Card className="p-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await startGym(null, fd);
            if (r?.url) router.push(r.url);
            setState(r);
          });
        }}
      >
        <Field label="Gym name"><Input name="gym_name" required maxLength={80} placeholder="e.g. Harbor Strength" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={byAdmin ? "Owner's first name" : "Your first name"}><Input name="first_name" required autoComplete="given-name" /></Field>
          <Field label="Last name"><Input name="last_name" autoComplete="family-name" /></Field>
        </div>
        <Field label={byAdmin ? "Owner's email" : "Your email"}><Input name="email" type="email" required autoComplete="email" /></Field>
        {!byAdmin && <Field label="Password" hint="At least 8 characters"><Input name="password" type="password" required minLength={8} autoComplete="new-password" /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="City"><Input name="city" autoComplete="address-level2" /></Field>
          <Field label="State"><Input name="state" autoComplete="address-level1" /></Field>
        </div>
        <Field label="Time zone" hint="Class times, reminders and reports use this.">
          <Select name="timezone" defaultValue="America/Los_Angeles" ref={pickLocalZone}>{TIME_ZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}</Select>
        </Field>
        <Field label="About how many members?" hint={plan ? `We'll start the trial on ${plan.name} (${money(plan.price_month_cents)}/month after the trial). You can switch any time.` : `Every plan is free for ${trialDays} days.`}>
          <Input name="members" type="number" min={0} max={5000} value={members} onChange={(e) => setMembers(e.target.value)} placeholder="e.g. 120" />
        </Field>
        <Toggle name="sample" label="Load sample data to try things out" hint="Practice members, classes and history. Remove it with one button in Settings when you're ready." />
        {!byAdmin && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="terms" required className="mt-0.5 size-4 accent-[var(--brand)]" />
            <span>I agree to the <a href="/terms" target="_blank" className="underline">terms of service</a> and <a href="/privacy" target="_blank" className="underline">privacy policy</a>.</span>
          </label>
        )}
        <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
          <label>Company website<input name="company_website" tabIndex={-1} autoComplete="off" /></label>
        </div>
        {state?.error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2" role="alert">{state.error}</p>}
        <Button size="lg" className="w-full" disabled={pending} data-testid="start-submit">
          {pending && <Loader2 className="animate-spin" size={18} />}{byAdmin ? "Add gym" : "Start my free trial"}
        </Button>
      </form>
    </Card>
  );
}
