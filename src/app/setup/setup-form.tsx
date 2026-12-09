"use client";
import { useActionState } from "react";
import { createGym } from "./actions";
import { Button, Card, Field, Input, Toggle } from "@/components/ui";
import { Loader2 } from "lucide-react";

export function SetupForm() {
  const [state, action, pending] = useActionState(createGym, null);
  return (
    <Card className="p-6">
      <form action={action} className="space-y-4">
        <Field label="Gym name" hint="Use a placeholder if you're mid-rebrand. You can change it any time.">
          <Input name="gym_name" required placeholder="Carson CrossFit" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Your first name"><Input name="first_name" required autoComplete="given-name" /></Field>
          <Field label="Last name"><Input name="last_name" autoComplete="family-name" /></Field>
        </div>
        <Field label="Your email"><Input name="email" type="email" required autoComplete="email" /></Field>
        <Field label="Password" hint="At least 8 characters"><Input name="password" type="password" required autoComplete="new-password" /></Field>
        <Toggle name="sample" defaultChecked label="Load sample data" hint="60 members, 20 leads, families and history so you can try everything. Remove it with one button in Settings." />
        {state?.error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{state.error}</p>}
        <Button size="lg" className="w-full" disabled={pending}>
          {pending && <Loader2 className="animate-spin" size={18} />}Create my gym
        </Button>
      </form>
    </Card>
  );
}
