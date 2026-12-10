"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { joinChallenge } from "@/lib/community-actions";
import { Loader2 } from "lucide-react";

export function JoinButton({ challengeId, personId, joined, label }: { challengeId: string; personId: string; joined: boolean; label?: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button size="sm" variant={joined ? "outline" : "primary"} disabled={pending} data-join={challengeId}
        onClick={() => start(async () => { const r = await joinChallenge(challengeId, personId, !joined); setErr(r.error ?? null); })}>
        {pending && <Loader2 size={14} className="animate-spin" />}{joined ? `Leave${label ? ` (${label})` : ""}` : `Join${label ? ` (${label})` : ""}`}
      </Button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}
