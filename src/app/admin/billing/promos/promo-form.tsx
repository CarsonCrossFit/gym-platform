"use client";
import { useActionState, useState, useTransition } from "react";
import { Card, Field, Input, Select, Button } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { createPromo, togglePromo } from "../actions";

export function PromoForm() {
  const [state, action] = useActionState(createPromo, null);
  const [type, setType] = useState("percent");
  const [duration, setDuration] = useState("once");
  return (
    <Card className="p-5">
      <h3 className="font-semibold mb-3">New code</h3>
      <form action={action} className="space-y-3">
        <Field label="Code"><Input name="code" required placeholder="FRIENDWEEK" className="uppercase font-mono" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Discount">
            <Select name="type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="percent">% off</option><option value="amount">$ off</option>
            </Select>
          </Field>
          {type === "percent"
            ? <Field label="Percent"><Input name="percent" inputMode="numeric" required placeholder="20" /></Field>
            : <Field label="Dollars"><Input name="amount" inputMode="decimal" required placeholder="50" /></Field>}
        </div>
        <Field label="Applies to">
          <Select name="duration" value={duration} onChange={(e) => setDuration(e.target.value)}>
            <option value="once">First payment only</option>
            <option value="repeating">First few months</option>
            <option value="forever">Every payment</option>
          </Select>
        </Field>
        {duration === "repeating" && <Field label="Months"><Input name="months" inputMode="numeric" required placeholder="3" /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Max uses"><Input name="max" inputMode="numeric" placeholder="No limit" /></Field>
          <Field label="Ends on"><Input name="expires" type="date" /></Field>
        </div>
        <SubmitButton className="w-full">Create code</SubmitButton>
        <Result state={state} />
      </form>
    </Card>
  );
}

export function PromoToggle({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { await togglePromo(id, !active); })}>
      {active ? "Turn off" : "Turn on"}
    </Button>
  );
}
