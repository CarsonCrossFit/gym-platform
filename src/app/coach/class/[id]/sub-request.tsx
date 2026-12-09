"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";
import { Sheet } from "@/components/sheet";
import { Result } from "@/components/form-bits";
import { requestSub, withdrawSub } from "@/app/admin/schedule/actions";
import { Repeat } from "lucide-react";

export function SubRequest({ sessionId, openId }: { sessionId: string; openId: string | null }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (openId) return <Button variant="outline" size="lg" disabled={pending} onClick={() => start(async () => { setRes(await withdrawSub(openId)); router.refresh(); })}>Sub requested · undo</Button>;
  return (
    <>
      <Button variant="outline" size="lg" onClick={() => setOpen(true)}><Repeat size={18} />Request a sub</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Request a sub">
        <p className="text-sm text-muted mb-3">Other coaches see it on their Today screen and can take it with one tap. The owner sees it on the schedule.</p>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (optional)" />
        <Button size="lg" className="w-full mt-3" disabled={pending} onClick={() => start(async () => { const r = await requestSub(sessionId, note); setRes(r); if (!r.error) { setOpen(false); router.refresh(); } })}>Send request</Button>
        <div className="mt-2"><Result state={res} /></div>
      </Sheet>
    </>
  );
}
