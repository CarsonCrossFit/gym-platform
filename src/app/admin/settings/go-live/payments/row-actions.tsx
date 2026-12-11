"use client";
import { copyText } from "@/lib/copy";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, CreditCard, Loader2, RotateCcw, Send, SkipForward, Undo2 } from "lucide-react";
import type { SwitchStatus } from "@/lib/billing-switch";
import { retrySwitch, sendLinks, skipSwitch, type R } from "../actions";

/** Per-member buttons on the Moving payments list. */
export function RowActions({ membershipId, status, link }: { membershipId: string; status: SwitchStatus; link: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<R>(null);
  const [copied, setCopied] = useState(false);
  const router = useRouter();
  const run = (fn: () => Promise<R>) => start(async () => { setMsg(await fn()); router.refresh(); });
  const btn = "inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 h-8 text-xs font-medium hover:bg-bg disabled:opacity-50";
  if (status === "scheduled") return null;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1.5 justify-end">
        {pending && <Loader2 size={14} className="animate-spin self-center" />}
        {status !== "skipped" && (
          <>
            <button type="button" className={btn} onClick={async () => { await copyText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }} title="Copy their secure link">
              {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Link"}
            </button>
            <a className={btn} href={`${link}?desk=1`} target="_blank" rel="noreferrer" title="Open on the front-desk iPad so they can type their card"><CreditCard size={13} />At desk</a>
            <button type="button" className={btn} disabled={pending} onClick={() => run(() => sendLinks([membershipId]))} data-testid="row-send"><Send size={13} />{status === "invited" ? "Resend" : "Send"}</button>
            {status === "failed" && <button type="button" className={btn} disabled={pending} onClick={() => run(() => retrySwitch(membershipId))}><RotateCcw size={13} />Retry</button>}
            <button type="button" className={btn} disabled={pending} onClick={() => run(() => skipSwitch(membershipId, true))} title="Leave this one out (e.g. pays cash or is cancelling)"><SkipForward size={13} />Skip</button>
          </>
        )}
        {status === "skipped" && <button type="button" className={btn} disabled={pending} onClick={() => run(() => skipSwitch(membershipId, false))}><Undo2 size={13} />Put back</button>}
      </div>
      {msg && <p className={`text-xs text-right ${msg.error ? "text-red-600" : "text-emerald-700"}`}>{msg.error ?? msg.ok}</p>}
    </div>
  );
}
