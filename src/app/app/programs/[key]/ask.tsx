"use client";
import { useState, useTransition } from "react";
import Link from "@/components/link";
import { Button } from "@/components/ui";
import { memberSend } from "@/app/app/messages/actions";
import { Check, Loader2 } from "lucide-react";

/** Sends one ready-made message to the gym team (they get it in their inbox, with a push). */
export function AskAbout({ message, label }: { message: string; label: string }) {
  const [state, setState] = useState<{ ok?: boolean; error?: string } | null>(null);
  const [pending, start] = useTransition();
  if (state?.ok) return (
    <div className="rounded-xl bg-emerald-50 text-emerald-900 p-3 text-sm" role="status" data-testid="ask-sent">
      <p className="font-medium flex items-center gap-2"><Check size={16} />Sent to the team</p>
      <p className="mt-0.5">They&apos;ll reply in <Link href="/app/messages" className="font-medium underline underline-offset-2">Messages</Link>.</p>
    </div>
  );
  return (
    <div className="space-y-2">
      <Button size="lg" className="w-full" disabled={pending} onClick={() => start(async () => setState(await memberSend(message)))}>{pending && <Loader2 size={16} className="animate-spin" />}{label}</Button>
      <p className="text-xs text-muted text-center">Sends: &ldquo;{message}&rdquo;</p>
      {state?.error && <p className="text-sm text-red-600" role="alert">{state.error}</p>}
    </div>
  );
}
