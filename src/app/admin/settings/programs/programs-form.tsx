"use client";
import { useActionState } from "react";
import Link from "@/components/link";
import { Card, CardHeader, Input } from "@/components/ui";
import { SubmitButton, FormActions } from "@/components/form-bits";
import { savePrograms } from "../actions";
import type { Settings } from "@/lib/types";

const DAYS: [string, string][] = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];

export function ProgramsForm({ hours }: { hours: Settings["hours"] }) {
  const [state, action] = useActionState(savePrograms, null);
  return (
    <form action={action} className="space-y-6">
      <p className="text-sm text-muted">Class types, appointment types and services are on <Link href="/admin/settings/types" className="underline">Class &amp; appointment types</Link>.</p>
      <Card>
        <CardHeader title="Business hours" />
        <div className="divide-y divide-line">
          {DAYS.map(([k, l]) => (
            <div key={k} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
              <span className="w-28 text-sm font-medium">{l}</span>
              <Input type="time" name={`open_${k}`} defaultValue={hours[k]?.open ?? "05:00"} aria-label={`${l} opens`} className="h-10 w-32" />
              <span className="text-sm text-muted">to</span>
              <Input type="time" name={`close_${k}`} defaultValue={hours[k]?.close ?? "20:00"} aria-label={`${l} closes`} className="h-10 w-32" />
              <label className="inline-flex items-center gap-2 text-sm text-muted"><input type="checkbox" name={`closed_${k}`} defaultChecked={hours[k]?.closed} /> Closed</label>
            </div>
          ))}
        </div>
      </Card>
      <FormActions state={state}><SubmitButton>Save</SubmitButton></FormActions>
    </form>
  );
}
