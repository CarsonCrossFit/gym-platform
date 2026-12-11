"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send, Loader2 } from "lucide-react";
import { sendTestInvite } from "@/lib/invite-actions";

/** Sends yourself a sample class invite, so you can see the push and the Home card. */
export function TestInvite() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async () => {
    setBusy(true); setMsg(null);
    const r = await sendTestInvite();
    setBusy(false);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: r.pushed ? "Sent. Check your phone, and your Home screen." : "Sent to your Home screen. Turn on notifications above to also get it on your phone." });
    router.refresh();
  };
  return (
    <div className="mt-3 border-t border-line pt-3">
      <button type="button" onClick={go} disabled={busy} data-testid="test-invite"
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium disabled:opacity-60">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} aria-hidden />}Send me a test invite
      </button>
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-emerald-800" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
