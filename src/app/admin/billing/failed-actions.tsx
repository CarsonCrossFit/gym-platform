"use client";
import { copyText } from "@/lib/copy";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { MessageSquareText, Copy, FastForward, Loader2, Check } from "lucide-react";
import { updateLinkFor, simulateDunningDay } from "./actions";

export function FailedActions({ membershipId, canSimulate }: { membershipId: string; canSimulate: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const text = () => start(async () => {
    const r = await updateLinkFor(membershipId);
    if (r.error || !r.link) return setMsg(r);
    if (!r.phone) { setMsg({ error: "No phone number on file. Copy the link instead." }); return; }
    const body = `Hi ${r.name ?? ""}, your membership payment didn't go through. You can update your card here: ${r.link}`;
    window.location.href = `sms:${r.phone}?&body=${encodeURIComponent(body)}`;
  });
  const copy = () => start(async () => {
    const r = await updateLinkFor(membershipId);
    if (!r.link) return setMsg(r);
    await copyText(r.link);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  });
  const sim = () => start(async () => setMsg(await simulateDunningDay(membershipId)));

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap gap-2 justify-end">
        <Button size="sm" variant="secondary" onClick={text} disabled={pending}><MessageSquareText size={15} />Text update link</Button>
        <Button size="sm" variant="outline" onClick={copy} disabled={pending} aria-label="Copy update-card link">{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied" : "Copy link"}</Button>
        {canSimulate && <Button size="sm" variant="ghost" onClick={sim} disabled={pending} title="Test mode: jump one day ahead in the follow-up">{pending ? <Loader2 size={15} className="animate-spin" /> : <FastForward size={15} />}Simulate next day</Button>}
      </div>
      {msg && <p className={`text-xs ${msg.error ? "text-red-600" : "text-emerald-700"} max-w-sm text-right`} role="status">{msg.error ?? msg.ok}</p>}
    </div>
  );
}
