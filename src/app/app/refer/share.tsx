"use client";
import { copyText } from "@/lib/copy";
import { useState, useSyncExternalStore } from "react";
import { Share2, Copy, Check, MessageSquareText } from "lucide-react";

export function ShareLink({ link, text }: { link: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = useSyncExternalStore(() => () => {}, () => "share" in navigator, () => false);
  return (
    <div className="mt-4 space-y-2">
      <p className="text-sm font-mono break-all rounded-xl bg-bg border border-line px-3 py-2">{link}</p>
      <div className="grid grid-cols-2 gap-2">
        {canShare ? (
          <button onClick={() => navigator.share({ title: "Free intro", text, url: link }).catch(() => {})} className="h-12 rounded-lg bg-brand text-brand-fg font-semibold inline-flex items-center justify-center gap-2"><Share2 size={18} />Share</button>
        ) : (
          <a href={`sms:?&body=${encodeURIComponent(`${text} ${link}`)}`} className="h-12 rounded-lg bg-brand text-brand-fg font-medium inline-flex items-center justify-center gap-2"><MessageSquareText size={18} />Text it</a>
        )}
        <button onClick={async () => { await copyText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="h-12 rounded-lg border border-line font-semibold inline-flex items-center justify-center gap-2">
          {copied ? <Check size={18} /> : <Copy size={18} />}{copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
