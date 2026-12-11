"use client";
import { copyText } from "@/lib/copy";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { importProgramming, importPastedProgramming, publishWeek } from "@/lib/programming-import";
import { pastePrompt } from "@/lib/programming-prompt";
import type { LevelNames } from "@/lib/workouts";
import { Check, Copy, ExternalLink, FileUp, Send, Loader2, Sparkles } from "lucide-react";

export function ImportCard({ programs, program, nextMonday, keyReady, names }: { programs: { key: string; name: string }[]; program: string; nextMonday: string; keyReady: boolean; names?: LevelNames }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"upload" | "paste">(keyReady ? "upload" : "paste");
  const [week, setWeek] = useState(nextMonday);
  const [copied, setCopied] = useState(false);
  const [upState, upAction, upPending] = useActionState(importProgramming, null);
  const [pasteState, pasteAction, pastePending] = useActionState(importPastedProgramming, null);
  const router = useRouter();
  if (!open) return <Button variant="outline" size="sm" className="h-9" onClick={() => setOpen(true)} data-testid="import-open"><Sparkles size={16} />Import programming PDF</Button>;
  const state = mode === "upload" ? upState : pasteState;
  const tab = (m: "upload" | "paste", label: string) => (
    <button type="button" onClick={() => setMode(m)} data-testid={`import-mode-${m}`}
      className={`flex-1 rounded-lg px-3 min-h-10 text-sm font-medium ${mode === m ? "bg-surface text-ink" : "text-muted"}`}>{label}</button>
  );
  const fields = (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="Program"><Select name="program_key" defaultValue={program}>{programs.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
      <Field label="Week starting (Monday)"><Input type="date" name="week_start" value={week} onChange={(e) => setWeek(e.target.value)} required /></Field>
    </div>
  );
  const replaceBox = <label className="flex items-center gap-2 text-sm min-h-10"><input type="checkbox" name="replace" className="h-5 w-5 accent-[var(--brand)]" />Replace days that already have a workout</label>;
  const after = (
    <>
      <Result state={state} />
      {state?.skipped?.length ? <p className="text-sm text-muted">Already had a workout, so left alone: {state.skipped.join(", ")}.</p> : null}
      {state?.ok && state.week && <Button type="button" variant="outline" onClick={() => { setOpen(false); router.push(`?program=${encodeURIComponent(String(program))}&week=${state.week}`); }}>Review that week</Button>}
    </>
  );
  return (
    <div className="w-full rounded-2xl border border-line bg-surface p-4 space-y-3">
      <div className="flex items-center gap-2"><FileUp size={18} /><h2 className="font-semibold flex-1">Import a programming PDF</h2><button className="text-sm text-muted hover:underline min-h-10" onClick={() => setOpen(false)}>Close</button></div>
      <p className="text-sm text-muted">Claude reads the PDF and fills in each day: parts, scoring, your levels side by side, and coach notes. They&apos;re saved as drafts, so members see nothing until you post them.</p>
      <div className="flex gap-1 rounded-xl bg-bg p-1" role="tablist">
        {tab("paste", "Use my Claude chat (free)")}
        {tab("upload", "Upload here (API key)")}
      </div>

      {mode === "upload" ? (
        <form action={upAction} className="space-y-3">
          {!keyReady && <p className="text-sm text-amber-800 bg-amber-50 rounded-xl p-3">This way needs an Anthropic API key first: add <b>ANTHROPIC_API_KEY</b> in Vercel (Settings &gt; Environment Variables), then redeploy. Or use your Claude chat instead (free).</p>}
          <Field label="PDF"><Input type="file" name="pdf" accept="application/pdf" required className="pt-2" /></Field>
          {fields}
          {replaceBox}
          <div className="flex items-center gap-3">
            <SubmitButton>Read PDF</SubmitButton>
            {upPending && <span className="text-sm text-muted inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Reading the PDF. This can take a minute or two…</span>}
          </div>
          {after}
        </form>
      ) : (
        <form action={pasteAction} className="space-y-3">
          {fields}
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>
              <span className="inline-flex flex-wrap items-center gap-2">Copy the prompt (it&apos;s set for the week above):
                <Button type="button" size="sm" variant="outline" data-testid="copy-prompt"
                  onClick={async () => { await copyText(pastePrompt(week, names)); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy prompt"}
                </Button>
              </span>
            </li>
            <li>Open a new Claude chat (<a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="font-medium text-brand-strong inline-flex items-center gap-1">claude.ai<ExternalLink size={12} /></a> or the Claude app), attach the PDF, paste the prompt and send.</li>
            <li>When Claude answers, tap the <b>Copy</b> button on its code block and paste it below.</li>
          </ol>
          <Field label="Claude's answer">
            <Textarea name="pasted" required rows={6} data-testid="pasted-answer" placeholder='{ "days": [ ... ] }' className="font-mono text-sm" />
          </Field>
          {replaceBox}
          <div className="flex items-center gap-3">
            <SubmitButton>Make draft workouts</SubmitButton>
            {pastePending && <span className="text-sm text-muted inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Saving…</span>}
          </div>
          {after}
        </form>
      )}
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
