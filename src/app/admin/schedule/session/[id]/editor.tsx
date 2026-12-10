"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, Button, Input, Field, Textarea } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { Dialog } from "@/components/dialog";
import { updateSession, cancelSession, restoreSession } from "../../actions";

type S = { id: string; capacity: number; coach_ids: string[]; note: string; room: string; name: string; status: string; date: string; time: string; duration: number; booked: number };
type R = { error?: string; ok?: string } | null;

export function SessionEditor({ s, coaches }: { s: S; coaches: { id: string; name: string }[] }) {
  const router = useRouter();
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [coachIds, setCoachIds] = useState(s.coach_ids);
  const run = (p: Promise<R>) => start(async () => { const r = await p; setRes(r); router.refresh(); });

  return (
    <Card className="p-4 space-y-3">
      <p className="font-semibold">Change this date only</p>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(updateSession(s.id, {
          capacity: Number(fd.get("capacity")), coach_ids: coachIds, note: String(fd.get("note")), room: String(fd.get("room")),
          name: String(fd.get("name")), date: s.date, time: String(fd.get("time")), duration_min: Number(fd.get("duration")),
        }));
      }}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Class size"><Input name="capacity" type="number" min={1} defaultValue={s.capacity} /></Field>
          <Field label="Start time"><Input name="time" defaultValue={s.time} /></Field>
          <Field label="Length (min)"><Input name="duration" type="number" defaultValue={s.duration} /></Field>
          <Field label="Room"><Input name="room" defaultValue={s.room} /></Field>
        </div>
        <Field label="Name"><Input name="name" defaultValue={s.name} /></Field>
        <Field label="Coach (sub)">
          <div className="flex flex-wrap gap-1.5">
            {coaches.map((c) => {
              const on = coachIds.includes(c.id);
              return <button type="button" key={c.id} aria-pressed={on} onClick={() => setCoachIds(on ? coachIds.filter((x) => x !== c.id) : [...coachIds, c.id])}
                className={`h-9 px-3 rounded-lg border text-sm ${on ? "border-brand bg-brand-soft text-brand-strong" : "border-line"}`}>{c.name.replace(/ \(sample\)$/, "")}</button>;
            })}
          </div>
        </Field>
        <Field label="Note for members"><Textarea name="note" defaultValue={s.note} className="min-h-14" /></Field>
        <Button disabled={pending} className="w-full">Save changes</Button>
      </form>
      <Result state={res} />
      <div className="border-t border-line pt-3">
        {s.status === "cancelled"
          ? <Button variant="outline" className="w-full" disabled={pending} onClick={() => run(restoreSession(s.id))}>Put this class back on</Button>
          : <Button variant="ghost" className="w-full text-red-700" onClick={() => setCancelOpen(true)}>Cancel this class</Button>}
      </div>
      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel this class?">
        <p className="text-sm text-muted mb-3">{s.booked ? `${s.booked} ${s.booked === 1 ? "person is" : "people are"} booked or waiting. They'll get a text, push and email, and pack credits go back.` : "Nobody is booked yet."}</p>
        <Field label="Reason (members see it)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Coach is sick, sorry!" /></Field>
        <div className="mt-4 flex gap-2">
          <Button variant="danger" disabled={pending} onClick={() => { setCancelOpen(false); run(cancelSession(s.id, reason)); }}>Cancel class</Button>
          <Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep it</Button>
        </div>
      </Dialog>
    </Card>
  );
}
