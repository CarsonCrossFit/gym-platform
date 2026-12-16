"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquareText, Mail, Smartphone, Bell, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Voicemail, StickyNote, Send, AlertCircle, Bot, Megaphone, CheckCheck, Check, Clock, Braces } from "lucide-react";
import { Button, Input, Textarea, Select } from "@/components/ui";
import { sendTo } from "@/app/admin/messages/actions";
import { renderTemplate, smsSegments } from "@/lib/crm-text";
import { MERGE_FIELDS_ALL } from "@/lib/comms-text";
import { cn } from "@/lib/utils";
import { outbox, useOutbox } from "@/lib/outbox";

export type Msg = {
  id: string; kind: string; direction: string | null; status: string | null; error: string | null; subject: string | null; body: string;
  created_at: string; author: string | null; automation: string | null; campaign: boolean; test: boolean;
  /** a call through the gym number (Settings > Phone calls): its outcome, and a voicemail or recording to play */
  call?: { id: string; outcome: string; rec: number };
};
export type ThreadPerson = {
  id: string; first_name: string; phone: string | null; email: string | null; user_id: string | null;
  sms_opt_in: boolean; sms_opted_out_at: string | null; email_unsubscribed_at: string | null;
};

const ICON: Record<string, typeof Mail> = { text: MessageSquareText, email: Mail, app: Smartphone, push: Bell, call: Phone, note: StickyNote };
const KIND_LABEL: Record<string, string> = { text: "Text", email: "Email", app: "App", push: "Push", call: "Call", note: "Note" };

function stamp(iso: string, tz: string) {
  const d = new Date(iso);
  const today = new Date().toLocaleDateString("en-US", { timeZone: tz });
  const day = d.toLocaleDateString("en-US", { timeZone: tz });
  const time = d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return day === today ? time : `${d.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}, ${time}`;
}

function StatusLine({ m }: { m: Msg }) {
  if (m.direction !== "out") return null;
  const s = m.status;
  if (s === "delivered") return <span className="inline-flex items-center gap-0.5"><CheckCheck size={12} />Delivered</span>;
  if (s === "sent") return <span className="inline-flex items-center gap-0.5"><Check size={12} />Sent</span>;
  if (s === "queued" || s === "sending") return <span className="inline-flex items-center gap-0.5"><Clock size={12} />Sending…</span>;
  if (s === "not_sent") return <span className="inline-flex items-center gap-0.5 text-amber-700"><AlertCircle size={12} />Not sent: {m.error}</span>;
  if (s === "failed") return <span className="inline-flex items-center gap-0.5 text-red-600"><AlertCircle size={12} />Failed: {m.error}</span>;
  return null;
}

/** Chat-style history: theirs on the left, ours on the right; calls and notes in the middle. */
export function MessageList({ messages: saved, tz, className, personId }: { messages: Msg[]; tz: string; className?: string; personId?: string }) {
  const end = useRef<HTMLDivElement>(null);
  const pending = useOutbox(personId);
  const ids = useMemo(() => new Set(saved.map((m) => m.id)), [saved]);
  // once the real message is in the list, drop its placeholder
  useEffect(() => { outbox.remove(pending.filter((p) => p.realId && ids.has(p.realId)).map((p) => p.tempId)); }, [ids, pending]);
  const messages = useMemo(() => [...saved, ...pending.filter((p) => !(p.realId && ids.has(p.realId))).map((p): Msg => ({
    id: p.tempId, kind: p.kind, direction: "out", status: p.error ? "failed" : "queued", error: p.error ?? null, subject: p.subject, body: p.body,
    created_at: p.created_at, author: null, automation: null, campaign: false, test: false,
  }))], [saved, pending, ids]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  if (!messages.length) return <div className={cn("grid place-items-center text-sm text-muted p-8 text-center", className)}>No messages yet. Say hi below.</div>;
  return (
    <div className={cn("space-y-3 p-4 overflow-y-auto", className)} aria-live="polite">
      {messages.map((m) => {
        const Icon = ICON[m.kind] ?? MessageSquareText;
        if (m.call) return <CallLine key={m.id} m={m} tz={tz} />;
        if (m.kind === "call" || m.kind === "note") {
          return (
            <div key={m.id} className="flex justify-center">
              <p className="max-w-[85%] text-xs text-muted bg-zinc-100 rounded-full px-3 py-1.5 inline-flex items-center gap-1.5">
                <Icon size={12} />{KIND_LABEL[m.kind]}{m.author ? ` by ${m.author}` : ""}: {m.body.slice(0, 140)} · {stamp(m.created_at, tz)}
              </p>
            </div>
          );
        }
        const mine = m.direction === "out";
        return (
          <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
            <div className={cn("max-w-[85%] sm:max-w-[70%]")}>
              <div className={cn("rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words",
                mine ? "bg-brand text-brand-fg rounded-br-md" : "bg-surface border border-line rounded-bl-md",
                mine && (m.status === "failed" || m.status === "not_sent") && "bg-zinc-200 text-ink")}>
                {m.subject && m.kind === "email" && <p className={cn("font-semibold mb-1", mine ? "text-white" : "")}>{m.subject}</p>}
                {m.body}
              </div>
              <p className={cn("mt-1 text-xs text-muted flex flex-wrap items-center gap-x-2", mine ? "justify-end" : "")}>
                <span className="inline-flex items-center gap-1"><Icon size={12} />{KIND_LABEL[m.kind] ?? m.kind}</span>
                {m.automation && <span className="inline-flex items-center gap-1"><Bot size={12} />{m.automation}{m.test ? " (test)" : ""}</span>}
                {m.campaign && <span className="inline-flex items-center gap-1"><Megaphone size={12} />Campaign</span>}
                {mine && m.author && !m.automation && <span>{m.author}</span>}
                <span>{stamp(m.created_at, tz)}</span>
                <StatusLine m={m} />
              </p>
            </div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

/** A call through the gym number, on the side it came from: missed calls stand out, voicemails play right here. */
function CallLine({ m, tz }: { m: Msg; tz: string }) {
  const c = m.call!;
  const mine = m.direction === "out";
  const missed = !mine && (c.outcome === "missed" || c.outcome === "voicemail");
  const Icon = mine ? PhoneOutgoing : c.outcome === "voicemail" ? Voicemail : missed ? PhoneMissed : PhoneIncoming;
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")} data-call-line={c.outcome}>
      <div className={cn("max-w-[85%] sm:max-w-[70%] rounded-2xl border px-3.5 py-2.5 text-sm", missed ? "border-red-200 bg-red-50" : "border-line bg-surface")}>
        <p className={cn("flex items-start gap-2", missed && "text-red-900")}><Icon size={16} className="mt-0.5 shrink-0" aria-hidden /><span className="whitespace-pre-wrap break-words">{m.body}</span></p>
        {c.rec > 0 && c.id && <audio controls preload="none" src={`/api/calls/${c.id}/recording`} className="mt-2 h-10 w-64 max-w-full" data-testid="call-audio" />}
        <p className="mt-1 text-xs text-muted">{mine && m.author ? `${m.author} · ` : ""}{stamp(m.created_at, tz)}</p>
      </div>
    </div>
  );
}

/** Reply box: pick the channel, use a saved reply, insert merge fields, see the text length. */
export function Composer({ person, replies, defaultChannel, preview, autoFocus }: {
  person: ThreadPerson; replies: { id: string; title: string; body: string }[]; defaultChannel?: "sms" | "email" | "app";
  preview: Record<string, string>; autoFocus?: boolean;
}) {
  const router = useRouter();
  const canText = !!person.phone && !person.sms_opted_out_at;
  const canEmail = !!person.email;
  const canApp = !!person.user_id;
  const first = defaultChannel ?? (canText ? "sms" : canEmail ? "email" : "app");
  const [channel, setChannel] = useState<"sms" | "email" | "app">(first);
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [fields, setFields] = useState(false);
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const rendered = useMemo(() => renderTemplate(body, preview), [body, preview]);
  const segs = smsSegments(rendered);
  const note = channel === "sms"
    ? person.sms_opted_out_at ? "They replied STOP, so texts are off." : !person.phone ? "No phone number on file." : !person.sms_opt_in ? "They haven't opted in to texts. Only reply about what they asked; no promotions." : null
    : channel === "email" ? !person.email ? "No email on file." : person.email_unsubscribed_at ? "They unsubscribed from marketing email. One-to-one replies are fine." : null
    : !person.user_id ? "They don't use the app yet. It will show when they sign in." : null;
  const blocked = (channel === "sms" && !canText) || (channel === "email" && !canEmail);

  const insert = (t: string) => {
    const el = box.current;
    if (!el) { setBody((b) => b + t); return; }
    const s = el.selectionStart ?? body.length, e = el.selectionEnd ?? body.length;
    const next = body.slice(0, s) + t + body.slice(e);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + t.length, s + t.length); });
  };
  // Queue and move on: the box clears at once, the message shows as "Sending…" in the
  // conversation, and you can open other conversations or pages while it goes out.
  const send = () => {
    const text = body, subj = subject, ch = channel;
    if (!text.trim() || blocked) return;
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    outbox.add({ tempId, personId: person.id, kind: ch === "sms" ? "text" : ch, body: renderTemplate(text, preview), subject: ch === "email" ? subj || null : null, created_at: new Date().toISOString() });
    setRes(null); setBody(""); setSubject("");
    sendTo(person.id, ch, text, ch === "email" ? subj : undefined).then((r) => {
      if (r.error) {
        outbox.remove([tempId]);
        setRes({ error: r.error });
        setBody((b) => b || text); setSubject((x) => x || subj);
        return;
      }
      outbox.update(tempId, { realId: r.id });
      router.refresh();
      setTimeout(() => router.refresh(), 4000);
    }).catch(() => {
      outbox.update(tempId, { error: "couldn't reach the server. Check your connection and send it again" });
      setBody((b) => b || text);
    });
  };

  return (
    <div className="border-t border-line bg-surface p-3 space-y-2 pb-safe">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Send as" className="inline-flex rounded-xl bg-zinc-100 p-0.5">
          {([["sms", "Text", canText], ["email", "Email", canEmail], ["app", "App", true]] as const).map(([k, l, ok]) => (
            <button key={k} role="tab" aria-selected={channel === k} type="button" onClick={() => setChannel(k)}
              className={cn("h-8 px-3 rounded-[10px] text-sm font-medium", channel === k ? "bg-surface text-ink" : "text-muted", !ok && "line-through opacity-60")}>
              {l}
            </button>
          ))}
        </div>
        {replies.length > 0 && (
          <Select aria-label="Saved replies" className="h-8 w-auto text-sm" value="" onChange={(e) => { const r = replies.find((x) => x.id === e.target.value); if (r) setBody(r.body); }}>
            <option value="">Saved replies…</option>
            {replies.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </Select>
        )}
        <button type="button" onClick={() => setFields((f) => !f)} aria-expanded={fields} className="h-8 px-2.5 rounded-lg border border-line text-sm text-muted inline-flex items-center gap-1 hover:text-ink">
          <Braces size={14} />Fields
        </button>
        {!canApp && channel === "app" && null}
      </div>
      {fields && (
        <div className="flex flex-wrap gap-1.5">
          {MERGE_FIELDS_ALL.map((f) => (
            <button key={f.key} type="button" title={f.label} onClick={() => insert(`{${f.key}}`)} className="h-7 px-2 rounded-lg bg-zinc-100 text-xs font-mono hover:bg-zinc-200">{`{${f.key}}`}</button>
          ))}
        </div>
      )}
      {channel === "email" && <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" className="h-10" />}
      <div className="flex items-end gap-2">
        <Textarea ref={box} value={body} onChange={(e) => setBody(e.target.value)} rows={2} autoFocus={autoFocus}
          placeholder={`Message ${person.first_name}…`} aria-label="Message" className="min-h-11 max-h-48 resize-y"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim() && !blocked) send(); }} />
        <Button size="lg" aria-label="Send" disabled={!body.trim() || blocked} onClick={send} className="shrink-0">
          <Send size={18} /><span className="hidden sm:inline">Send</span>
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted min-h-4">
        <span className={cn(note && "text-amber-700")}>{note}</span>
        {channel === "sms" && body && <span>{rendered.length} characters · {segs} {segs === 1 ? "text" : "texts"}</span>}
      </div>
      {body.includes("{") && rendered !== body && <p className="text-xs text-muted"><span className="font-medium">Preview:</span> {rendered}</p>}
      {res?.error && <p role="alert" className="text-sm text-red-600">{res.error}</p>}
          </div>
  );
}
