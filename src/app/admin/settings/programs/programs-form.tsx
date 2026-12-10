"use client";
import { useActionState } from "react";
import { Card, CardHeader, Field, Input } from "@/components/ui";
import { SubmitButton, Result, FormActions } from "@/components/form-bits";
import { savePrograms } from "../actions";
import type { Program, Settings } from "@/lib/types";
import type { LevelNames } from "@/lib/workouts";

const DAYS: [string, string][] = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];

export function ProgramsForm({ programs, hours, levels }: { programs: Program[]; hours: Settings["hours"]; levels: LevelNames }) {
  const [state, action] = useActionState(savePrograms, null);
  return (
    <form action={action} className="space-y-6">
      <Card>
        <CardHeader title="Programs" subtitle="Turn programs on or off, rename them, or show them as Coming soon in the member app." />
        <div className="divide-y divide-line">
          {programs.map((p) => (
            <div key={p.key} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Input name={`name_${p.key}`} defaultValue={p.name} aria-label={`${p.name}: name`} className="h-10 flex-1 min-w-40" />
              <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name={`enabled_${p.key}`} defaultChecked={p.enabled} /> On</label>
              <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name={`soon_${p.key}`} defaultChecked={p.coming_soon} /> Coming soon</label>
            </div>
          ))}
        </div>
      </Card>
      <Card data-testid="level-names">
        <CardHeader title="Workout levels" subtitle="What your gym calls its three workout levels. Members pick one when they log a score, and leaderboards group by it." />
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-3">
          {([["rx", "Top level", "Rx, Advanced, Freedom"], ["scaled", "Middle level", "Scaled, Intermediate"], ["foundations", "Starter level", "Foundations, Beginner"]] as const).map(([k, label, hint]) => (
            <Field key={k} label={label} hint={`For example: ${hint}`}>
              <Input name={`level_${k}`} defaultValue={levels[k]} maxLength={24} required />
            </Field>
          ))}
        </div>
        <p className="px-5 pb-5 -mt-2 text-sm text-muted">Renaming keeps every score already logged; only the names change.</p>
      </Card>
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
