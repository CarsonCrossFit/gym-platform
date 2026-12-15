"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, Loader2, MessageCircle } from "lucide-react";
import { Button, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";
import { memberSend } from "./actions";

type M = { id: string; kind: string; direction: string; subject: string | null; body: string; created_at: string };

export function MemberChat({ initial, tz, linked }: { initial: M[]; tz: string; linked: boolean }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [initial.length]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 20000);
    return () => clearInterval(t);
  }, [router]);
  if (!linked) return <p className="text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</p>;
  const send = () => start(async () => {
    setErr(null);
    const r = await memberSend(body);
    if (r.error) setErr(r.error); else { setBody(""); router.refresh(); }
  });
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <>
      <div className="space-y-3 pb-40">
        {initial.length === 0 && (
          <div className="text-center py-10 text-muted">
            <MessageCircle className="mx-auto mb-2" size={32} />
            <p>Questions about classes, your membership or anything else? Send us a message.</p>
          </div>
        )}
        {initial.map((m) => {
          const mine = m.direction === "in";
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className="max-w-[85%]">
                <div className={cn("rounded-2xl px-3.5 py-2.5 text-base whitespace-pre-wrap break-words", mine ? "bg-brand text-brand-fg rounded-br-md" : "bg-surface border border-line rounded-bl-md")}>
                  {m.subject && m.kind === "email" && <p className="font-semibold mb-1">{m.subject}</p>}
                  {m.body}
                </div>
                <p className={cn("mt-1 text-xs text-muted", mine && "text-right")}>{m.kind === "text" ? "Text · " : m.kind === "email" ? "Email · " : ""}{when(m.created_at)}</p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 bg-bg/95 backdrop-blur border-t border-line">
        <div className="max-w-xl md:max-w-3xl mx-auto px-4 py-2.5 flex items-end gap-2">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} placeholder="Message the gym…" aria-label="Message" className="min-h-11 max-h-32 resize-none" />
          <Button size="lg" aria-label="Send" disabled={!body.trim() || pending} onClick={send} className="shrink-0">
            {pending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
          </Button>
        </div>
        {err && <p role="alert" className="max-w-xl md:max-w-3xl mx-auto px-4 pb-2 text-sm text-red-600">{err}</p>}
      </div>
    </>
  );
}
