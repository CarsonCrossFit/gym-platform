"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Loader2, Pencil } from "lucide-react";
import { Button, Card, CardHeader, Field, Input, Textarea, Select } from "@/components/ui";
import { Result, SubmitButton } from "@/components/form-bits";
import { MERGE_FIELDS_ALL } from "@/lib/comms-text";
import { saveReply, deleteReply, saveMessagingSettings } from "./actions";
import type { Contact, Rules } from "@/lib/types";

const hour = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}`;

export function SettingsTab({ replies, rules, contact }: { replies: { id: string; title: string; body: string }[]; rules: Rules; contact: Contact }) {
  const [state, action] = useActionState(saveMessagingSettings, null);
  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <Card>
        <CardHeader title="Saved replies" subtitle="One tap in the inbox. Merge fields fill in for each person." />
        <div className="px-5 pb-5 space-y-3">
          {replies.map((r) => <ReplyRow key={r.id} r={r} />)}
          <ReplyRow r={null} />
          <details className="text-xs text-muted">
            <summary className="cursor-pointer py-1">Merge fields you can use</summary>
            <ul className="mt-2 grid sm:grid-cols-2 gap-1">{MERGE_FIELDS_ALL.map((f) => <li key={f.key}><code className="font-mono text-ink">{`{${f.key}}`}</code> {f.label}</li>)}</ul>
          </details>
        </div>
      </Card>
      <Card>
        <CardHeader title="Texting and email settings" />
        <form action={action} className="px-5 pb-5 space-y-4">
          <Field label="Your gym's texting number" hint="The Twilio number members text. Inbound texts to it land in this inbox.">
            <Input name="sms_number" defaultValue={contact.sms_number ?? ""} placeholder="(310) 555-0123" inputMode="tel" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quiet hours start" hint="No marketing texts or pushes after this">
              <Select name="quiet_start_hour" defaultValue={String(rules.quiet_start_hour ?? 21)}>
                {Array.from({ length: 12 }, (_, i) => 12 + i).map((h) => <option key={h} value={h}>{hour(h)}</option>)}
              </Select>
            </Field>
            <Field label="Quiet hours end" hint="They wait until this time">
              <Select name="quiet_end_hour" defaultValue={String(rules.quiet_end_hour ?? 8)}>
                {Array.from({ length: 7 }, (_, i) => 5 + i).map((h) => <option key={h} value={h}>{hour(h)}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Google review link" hint="Used by {google_review_link}, e.g. in the day-30 onboarding email.">
            <Input name="google_review_url" type="url" defaultValue={contact.google_review_url ?? ""} placeholder="https://g.page/r/…/review" />
          </Field>
          <p className="text-xs text-muted">One-to-one replies and reminders aren&apos;t held by quiet hours. Campaigns and marketing automations are.</p>
          <Result state={state} />
          <SubmitButton>Save</SubmitButton>
        </form>
      </Card>
    </div>
  );
}

function ReplyRow({ r }: { r: { id: string; title: string; body: string } | null }) {
  const router = useRouter();
  const [edit, setEdit] = useState(!r ? false : false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState(r?.title ?? "");
  const [body, setBody] = useState(r?.body ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = r ? edit : adding;
  if (!open) {
    return r ? (
      <div className="flex items-start gap-3 rounded-xl border border-line p-3">
        <div className="min-w-0 flex-1"><p className="font-medium text-sm">{r.title}</p><p className="text-sm text-muted line-clamp-2">{r.body}</p></div>
        <button type="button" aria-label={`Edit ${r.title}`} onClick={() => setEdit(true)} className="h-10 w-10 grid place-items-center rounded-lg text-muted hover:text-ink hover:bg-zinc-100"><Pencil size={16} /></button>
        <button type="button" aria-label={`Delete ${r.title}`} disabled={pending} onClick={() => start(async () => { await deleteReply(r.id); router.refresh(); })} className="h-10 w-10 grid place-items-center rounded-lg text-muted hover:text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>
      </div>
    ) : <Button variant="outline" onClick={() => setAdding(true)}><Plus size={16} />Add a saved reply</Button>;
  }
  return (
    <div className="rounded-xl border border-brand p-3 space-y-2">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name, e.g. Book an intro" aria-label="Reply name" />
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Hi {first_name}! …" aria-label="Reply text" />
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2">
        <Button disabled={pending} onClick={() => start(async () => {
          const res = await saveReply(r?.id ?? null, title, body);
          if (res.error) { setErr(res.error); return; }
          setEdit(false); setAdding(false); if (!r) { setTitle(""); setBody(""); } router.refresh();
        })}>{pending && <Loader2 size={16} className="animate-spin" />}Save</Button>
        <Button variant="outline" onClick={() => { setEdit(false); setAdding(false); }}>Cancel</Button>
      </div>
    </div>
  );
}
