"use client";
import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { CopyField } from "@/components/dialog";
import type { YouthTest } from "@/lib/youth";
import { saveAthleteTest, reportLink } from "@/lib/youth-actions";
import { Link2, RefreshCw } from "lucide-react";

export function TestEntry({ personId, tests, today }: { personId: string; tests: YouthTest[]; today: string }) {
  const [state, action] = useActionState(saveAthleteTest.bind(null, personId), null);
  return (
    <form action={action} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Test day"><Input type="date" name="tested_on" defaultValue={today} max={today} required /></Field>
        <Field label="Block (optional)"><Input name="block" placeholder="Winter block 1" /></Field>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {tests.map((t) => (
          <Field key={t.key} label={`${t.label} (${t.unit})`} hint={t.hint}><Input name={t.key} inputMode="decimal" aria-label={t.label} /></Field>
        ))}
      </div>
      <Field label="Coach note for parents (optional)"><Textarea name="notes" rows={2} className="py-2" /></Field>
      <Result state={state} />
      <SubmitButton>Save results</SubmitButton>
    </form>
  );
}

export function ShareReport({ personId, label = "Share progress report" }: { personId: string; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const get = (reset: boolean) => start(async () => { const r = await reportLink(personId, reset); setMsg(r.error ? r : null); if (r.url) setUrl(r.url); });
  return (
    <div className="space-y-2">
      {!url ? <Button variant="outline" disabled={pending} onClick={() => get(false)}><Link2 size={16} />{label}</Button> : (
        <>
          <p className="text-sm text-muted">Anyone with this link can see the report. Open it and tap &quot;Save as PDF&quot; for a copy.</p>
          <CopyField value={url} />
          <div className="flex gap-3 text-sm">
            <a href={url} target="_blank" rel="noreferrer" className="font-medium hover:underline">Open report</a>
            <button className="text-muted hover:underline inline-flex items-center gap-1" disabled={pending} onClick={() => get(true)}><RefreshCw size={12} />Make a new link</button>
          </div>
        </>
      )}
      <Result state={msg} />
    </div>
  );
}
