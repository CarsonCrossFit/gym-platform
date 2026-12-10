"use client";
import { useActionState, useEffect, useRef, useTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Textarea, Toggle, Button } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { saveAnnouncement, setAnnouncementVisible, deleteAnnouncement, type AnnState } from "@/lib/announcement-actions";
import type { Announcement } from "@/lib/announcements";
import { Eye, EyeOff, Trash2, Loader2 } from "lucide-react";

export function AnnouncementForm({ a, today, back }: { a?: Announcement | null; today: string; back: string }) {
  const [state, action, pending] = useActionState<AnnState, FormData>(saveAnnouncement, null);
  const [, startSubmit] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => { if (state?.ok) { if (a) router.push(back); else form.current?.reset(); } }, [state, a, back, router]);
  return (
    <form ref={form} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startSubmit(() => action(fd)); }} className="space-y-3" data-testid="announcement-form" key={a?.id ?? "new"}>
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Headline"><Input aria-label="Headline" name="title" defaultValue={a?.title} maxLength={120} placeholder="Holiday hours: closed Dec 25" required /></Field>
      <Field label="Details (optional)"><Textarea aria-label="Details (optional)" name="body" defaultValue={a?.body} rows={3} maxLength={1000} className="py-2" placeholder="Open 8-10 AM on Dec 24 and 26." /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="First day"><Input aria-label="First day" type="date" name="starts_on" defaultValue={a?.starts_on ?? today} required /></Field>
        <Field label="Last day" hint="Leave empty to keep showing it until you hide it."><Input aria-label="Last day" type="date" name="ends_on" defaultValue={a?.ends_on ?? ""} /></Field>
      </div>
      <div className="flex flex-wrap gap-x-6">
        <Toggle name="show_tv" defaultChecked={a ? a.show_tv : true} label="Show on the gym TV" />
        <Toggle name="show_app" defaultChecked={a ? a.show_app : true} label="Show in the member app" hint="At the top of the home screen." />
      </div>
      <Result state={state} />
      <div className="flex gap-2">
        <Button disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}{a ? "Save changes" : "Post announcement"}</Button>
        {a && <Button type="button" variant="ghost" onClick={() => router.push(back)}>Cancel</Button>}
      </div>
    </form>
  );
}

export function AnnouncementRowActions({ id, visible }: { id: string; visible: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-1">
      <Button type="button" size="sm" variant="ghost" disabled={pending} aria-label={visible ? "Hide" : "Show"}
        onClick={() => start(async () => { const r = await setAnnouncementVisible(id, !visible); setErr(r?.error ?? null); })}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}{visible ? "Hide" : "Show"}</Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} aria-label="Delete announcement"
        onClick={() => start(async () => { const r = await deleteAnnouncement(id); setErr(r?.error ?? null); })}><Trash2 size={16} /></Button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}
