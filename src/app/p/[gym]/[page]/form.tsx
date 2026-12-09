"use client";
import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Input, Textarea, Field } from "@/components/ui";
import { submitLanding, type LandingState } from "./actions";

export function LandingForm({ gymSlug, pageSlug, cta, askPhone, utm, refCode, source, gymName }: {
  gymSlug: string; pageSlug: string; cta: string; askPhone: boolean; utm: Record<string, string>; refCode: string; source: string; gymName: string;
}) {
  const [state, action, pending] = useActionState<LandingState, FormData>(submitLanding.bind(null, gymSlug, pageSlug), null);
  return (
    <form action={action} className="mt-6 space-y-4 rounded-2xl border border-line bg-surface p-4">
      <input type="hidden" name="utm" value={JSON.stringify(utm)} />
      <input type="hidden" name="ref" value={refCode} />
      <input type="hidden" name="source" value={source} />
      <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name"><Input name="first_name" autoComplete="given-name" required aria-invalid={state?.field === "first_name"} /></Field>
        <Field label="Last name"><Input name="last_name" autoComplete="family-name" /></Field>
      </div>
      {askPhone && <Field label="Mobile phone"><Input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(310) 555-0123" aria-invalid={state?.field === "phone"} /></Field>}
      <Field label="Email"><Input name="email" type="email" inputMode="email" autoComplete="email" required={!askPhone} aria-invalid={state?.field === "email"} /></Field>
      <Field label="Anything we should know? (optional)"><Textarea name="goal" rows={2} placeholder="Goals, injuries, questions" /></Field>
      <div className="space-y-3 text-sm">
        {askPhone && (
          <label className="flex gap-3 items-start">
            <input type="checkbox" name="sms_opt_in" className="mt-0.5 size-5 accent-[var(--brand)]" />
            <span>Text me reminders and updates from {gymName}. Msg &amp; data rates may apply. Reply STOP to opt out.</span>
          </label>
        )}
        <label className="flex gap-3 items-start">
          <input type="checkbox" name="email_opt_in" className="mt-0.5 size-5 accent-[var(--brand)]" />
          <span>Email me news and offers. Unsubscribe any time.</span>
        </label>
      </div>
      {state?.error && <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <button type="submit" disabled={pending}
        className="w-full min-h-12 rounded-2xl bg-brand text-brand-fg font-semibold text-[16px] disabled:opacity-50 flex items-center justify-center gap-2 active:scale-[.99] transition">
        {pending && <Loader2 size={18} className="animate-spin" />}{cta}
      </button>
    </form>
  );
}
