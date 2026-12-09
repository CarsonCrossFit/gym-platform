"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Card, Field, Input, Textarea } from "@/components/ui";
import { saveEvent, type EventDraft } from "../../actions";
import { Switch } from "../../client";

export function EventEditor({ id, initial }: { id: string | null; initial: EventDraft }) {
  const router = useRouter();
  const [d, setD] = useState<EventDraft>(initial);
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => { setD((x) => ({ ...x, [k]: v })); setRes(null); };
  const save = () => start(async () => {
    const r = await saveEvent(id, d);
    setRes(r);
    if (r.id && !id) router.replace(`/admin/marketing/events/${r.id}`);
    router.refresh();
  });
  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between rounded-xl border border-line px-3 py-1">
        <div>
          <p className="font-medium text-sm">{d.is_active ? "On" : "Off"}</p>
          <p className="text-xs text-muted">{d.is_active ? "Members see it in Bring a friend and can send invites." : "Hidden from members. Sign-ups are closed."}</p>
        </div>
        <Switch on={d.is_active} onChange={(v) => set("is_active", v)} label="Event is on" />
      </div>
      <Field label="Event name"><Input value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="Bring-a-Friend Week" /></Field>
      <Field label="What members see (optional)"><Textarea rows={2} value={d.description} onChange={(e) => set("description", e.target.value)} placeholder="Bring a friend to any class this week, free." /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts"><Input type="date" value={d.starts_on} onChange={(e) => set("starts_on", e.target.value)} /></Field>
        <Field label="Ends"><Input type="date" value={d.ends_on} min={d.starts_on} onChange={(e) => set("ends_on", e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Guest spots" hint="Blank = no limit"><Input inputMode="numeric" value={d.capacity} onChange={(e) => set("capacity", e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label="Guests per member"><Input inputMode="numeric" value={d.guest_passes} onChange={(e) => set("guest_passes", e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label="Tag guests as"><Input value={d.tag} onChange={(e) => set("tag", e.target.value.toLowerCase())} placeholder="bring-a-friend" /></Field>
      </div>
      {res?.error && <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800">{res.error}</p>}
      {res?.ok && <p role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-800">{res.ok}</p>}
      <div className="flex justify-end">
        <Button size="lg" onClick={save} disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}{id ? "Save" : "Create event"}</Button>
      </div>
    </Card>
  );
}
