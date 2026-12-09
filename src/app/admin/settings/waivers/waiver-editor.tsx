"use client";
import { useActionState, useState } from "react";
import { Card, CardHeader, Field, Input, Textarea } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { publishWaiver } from "../actions";

export function WaiverEditor({ title, body, version }: { title: string; body: string; version: number }) {
  const [state, action] = useActionState(publishWaiver, null);
  const [t, setT] = useState(title);
  const [b, setB] = useState(body);
  const changed = t !== title || b !== body;
  return (
    <Card>
      <CardHeader title={`Current waiver (version ${version})`} subtitle="Publishing a change creates a new version. Members will be asked to re-sign before their next booking." />
      <form action={action} className="space-y-4 px-5 pb-5">
        <Field label="Title"><Input name="title" value={t} onChange={(e) => setT(e.target.value)} /></Field>
        <Field label="Waiver text" hint="Plain text. Blank lines start a new paragraph."><Textarea name="body" rows={14} value={b} onChange={(e) => setB(e.target.value)} className="font-[inherit] leading-relaxed" /></Field>
        <div className="flex items-center gap-3">
          <SubmitButton>{changed ? `Publish as version ${version + 1}` : "No changes yet"}</SubmitButton>
          <Result state={state} />
        </div>
      </form>
    </Card>
  );
}
