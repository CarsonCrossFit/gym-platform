"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { importProgramming, publishWeek } from "@/lib/programming-import";
import { FileUp, Send, Loader2, Sparkles } from "lucide-react";

export function ImportCard({ programs, program, nextMonday, keyReady }: { programs: { key: string; name: string }[]; program: string; nextMonday: string; keyReady: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(importProgramming, null);
  const router = useRouter();
  if (!open) return <Button variant="outline" size="sm" className="h-9" onClick={() => setOpen(true)}><Sparkles size={16} />Import programming PDF</Button>;
  return (
    <div className="w-full rounded-2xl border border-line bg-surface p-4 space-y-3">
      <div className="flex items-center gap-2"><FileUp size={18} /><h2 className="font-semibold flex-1">Import a programming PDF</h2><button className="text-sm text-muted hover:underline" onClick={() => setOpen(false)}>Close</button></div>
      <p className="text-sm text-muted">Claude reads the PDF and fills in each day: parts, scoring, scaling, and coach notes. They're saved as drafts, so members see nothing until you post them.</p>
      {!keyReady && <p className="text-sm text-amber-800 bg-amber-50 rounded-xl p-3">This needs an Anthropic API key first: add <b>ANTHROPIC_API_KEY</b> in Vercel (Settings &gt; Environment Variables), then redeploy.</p>}
      <form action={action} className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="PDF"><Input type="file" name="pdf" accept="application/pdf" required className="pt-2" /></Field>
          <Field label="Program"><Select name="program_key" defaultValue={program}>{programs.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
          <Field label="Week starting (Monday)"><Input type="date" name="week_start" defaultValue={nextMonday} required /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="replace" className="h-5 w-5 accent-[var(--brand)]" />Replace days that already have a workout</label>
        <div className="flex items-center gap-3">
          <SubmitButton>Read PDF</SubmitButton>
          {pending && <span className="text-sm text-muted inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Reading the PDF. This can take a minute or two…</span>}
        </div>
        <Result state={state} />
        {state?.skipped?.length ? <p className="text-sm text-muted">Already had a workout, so left alone: {state.skipped.join(", ")}.</p> : null}
        {state?.ok && state.week && <Button type="button" variant="outline" onClick={() => { setOpen(false); router.push(`?program=${encodeURIComponent(String(program))}&week=${state.week}`); }}>Review that week</Button>}
      </form>
    </div>
  );
}

export function PublishWeekButton({ program, weekStart, drafts }: { program: string; weekStart: string; drafts: number }) {
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  if (!drafts && !msg) return null;
  return (
    <span className="inline-flex items-center gap-2">
      {drafts > 0 && <Button size="sm" disabled={pending} onClick={() => start(async () => setMsg(await publishWeek(program, weekStart)))}>{pending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}Post this week ({drafts} draft{drafts === 1 ? "" : "s"})</Button>}
      <Result state={msg} />
    </span>
  );
}
