"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui";
import { completeTask, snoozeTask, logContact, markIntro } from "../leads/actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string; ok?: string }>) => start(async () => { const r = await fn(); setDone(r.error ?? r.ok ?? null); router.refresh(); });
  return { pending, done, run };
}

export function TaskButtons({ id }: { id: string }) {
  const { pending, run } = useRun();
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => snoozeTask(id, 1))} title="Move to tomorrow"><Clock size={14} />Tomorrow</Button>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => completeTask(id))}>{pending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Done</Button>
    </div>
  );
}

export function ReachedOut({ personId, label, body }: { personId: string; label: string; body: string }) {
  const { pending, done, run } = useRun();
  if (done) return <span className="text-xs text-emerald-700">{done}</span>;
  return <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => logContact(personId, "call", body, "reached"))}><Check size={14} />{label}</Button>;
}

export function IntroButtons({ id }: { id: string }) {
  const { pending, run } = useRun();
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => markIntro(id, "attended"))}><Check size={14} />Showed</Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => markIntro(id, "no_show"))}><X size={14} />No-show</Button>
    </div>
  );
}
