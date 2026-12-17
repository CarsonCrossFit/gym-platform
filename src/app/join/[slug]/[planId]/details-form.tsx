"use client";
import { SmsConsentText } from "@/components/sms-consent";
import { useActionState } from "react";
import Link from "@/components/link";
import { Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/form-bits";
import { joinStart } from "./actions";

export function DetailsForm({ slug, planId, gymName }: { slug: string; planId: string; gymName: string }) {
  const [state, action] = useActionState(joinStart.bind(null, slug, planId), null);
  return (
    <form action={action} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name"><Input name="first_name" autoComplete="given-name" required /></Field>
        <Field label="Last name"><Input name="last_name" autoComplete="family-name" required /></Field>
      </div>
      <Field label="Email"><Input name="email" type="email" autoComplete="email" required /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Mobile"><Input name="phone" type="tel" autoComplete="tel" inputMode="tel" required /></Field>
        <Field label="Birthday"><Input name="birthday" type="date" autoComplete="bday" required /></Field>
      </div>
      <Field label="Create a password" hint="At least 8 characters."><Input name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
      <div className="space-y-2 pt-1">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="sms_opt_in" className="mt-0.5 h-5 w-5 accent-[var(--brand)]" /><span><SmsConsentText gymName={gymName} slug={slug} what="about my account and classes" /></span></label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="email_opt_in" defaultChecked className="mt-0.5 h-5 w-5 accent-[var(--brand)]" /><span>Email me news and events from {gymName}.</span></label>
      </div>
      {state?.error && (
        <p className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-700" role="alert">
          {state.error} {"signIn" in state && state.signIn && <Link className="underline font-medium" href={`/login?next=${encodeURIComponent(`/join/${slug}/${planId}/pay`)}`}>Sign in to continue</Link>}
        </p>
      )}
      <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-bg/90 backdrop-blur pb-safe">
        <SubmitButton className="w-full h-12 text-base">Continue to waiver</SubmitButton>
      </div>
    </form>
  );
}
