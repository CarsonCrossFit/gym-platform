"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { Loader2, Send, CalendarClock, FlaskConical, Trash2, Braces, MessageSquareText, Mail, Bell, Users2 } from "lucide-react";
import { Button, Card, CardHeader, Field, Input, Textarea, Select } from "@/components/ui";
import { Dialog } from "@/components/dialog";
import { renderTemplate, smsSegments } from "@/lib/crm-text";
import { MERGE_FIELDS_ALL, type SegmentFilter } from "@/lib/comms-text";
import { searchPeople } from "@/lib/booking-actions";
import { cn } from "@/lib/utils";
import { saveCampaign, testCampaign, launchCampaign, cancelSchedule, deleteCampaign, previewSegment, type CampaignDraft } from "../../actions";

type Seg = { id: string; name: string; description: string; filter: SegmentFilter };
type R = { error?: string; ok?: string } | null;

export function CampaignEditor({ id, status, sendAt, tz, me, draft: d0, segments }: {
  id: string; status: string; sendAt: string | null; tz: string; me: string | null; draft: CampaignDraft; segments: Seg[];
}) {
  const router = useRouter();
  const [d, setD] = useState<CampaignDraft>(d0);
  const [count, setCount] = useState<{ total: number; reachable: number | null; first?: string } | null>(null);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [schedOpen, setSchedOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const [fields, setFields] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const set = <K extends keyof CampaignDraft>(k: K, v: CampaignDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const seg = segments.find((s) => s.id === d.segment_id);

  useEffect(() => {
    let live = true;
    if (!seg) return;
    previewSegment(seg.filter, d.channel).then((r) => { if (live) setCount({ total: r.total, reachable: r.reachable, first: r.sample[0]?.first_name }); });
    return () => { live = false; };
  }, [seg, d.channel]);

  const vars = useMemo(() => ({
    first_name: count?.first ?? "Alex", last_name: "", gym_name: "[gym name]", staff_name: "[your name]", next_class: "CrossFit, Thu at 6:00 AM",
    plan: "3x per week", update_card_link: "[update-card link]", book_intro_link: "[intro link]", referral_link: "[their invite link]",
    app_link: "[app link]", google_review_link: "[review link]", gym_phone: "", gym_address: "",
  }), [count?.first]);
  const rendered = renderTemplate(d.body, vars);
  const segs = smsSegments(rendered);
  const reach = d.channel === "sms" ? count?.reachable ?? 0 : count?.total ?? 0;
  const editable = status === "draft" || status === "scheduled";

  const insert = (t: string) => {
    const el = box.current;
    const s = el?.selectionStart ?? d.body.length, e = el?.selectionEnd ?? d.body.length;
    set("body", d.body.slice(0, s) + t + d.body.slice(e));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + t.length, s + t.length); });
  };
  const run = (fn: () => Promise<R>, after?: () => void) => start(async () => { const r = await fn(); setRes(r); if (r && !r.error) after?.(); router.refresh(); });

  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-4 items-start">
      <div className="space-y-4">
        <Card>
          <div className="p-5 space-y-4">
            <Field label="Campaign name" hint="Only you see this."><Input value={d.name} onChange={(e) => set("name", e.target.value)} disabled={!editable} /></Field>
            <Field label="Who gets it">
              <div className="flex gap-2">
                <Select value={d.segment_id ?? ""} onChange={(e) => set("segment_id", e.target.value || null)} disabled={!editable} className="flex-1">
                  <option value="">Pick a segment…</option>
                  {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
                <Link href="/admin/marketing/segments/new" className="h-11 px-3 rounded-lg border border-line text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"><Users2 size={16} />New</Link>
              </div>
            </Field>
            {seg && <p className="text-sm text-muted -mt-2">{seg.description}</p>}
            <Field label="Send as">
              <div role="radiogroup" className="grid grid-cols-3 gap-2">
                {([["sms", "Text", MessageSquareText], ["email", "Email", Mail], ["push", "App push", Bell]] as const).map(([k, l, Icon]) => (
                  <button key={k} type="button" role="radio" aria-checked={d.channel === k} disabled={!editable} onClick={() => set("channel", k)}
                    className={cn("min-h-12 rounded-lg border text-sm font-semibold inline-flex items-center justify-center gap-2", d.channel === k ? "border-brand bg-brand-soft text-brand-strong" : "border-line")}>
                    <Icon size={16} />{l}
                  </button>
                ))}
              </div>
            </Field>
            {d.channel === "email" && <Field label="Subject"><Input value={d.subject} onChange={(e) => set("subject", e.target.value)} disabled={!editable} placeholder="e.g. We miss you, {first_name}!" /></Field>}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="body" className="text-sm font-medium">Message</label>
                <button type="button" onClick={() => setFields((x) => !x)} aria-expanded={fields} className="h-9 px-2.5 rounded-lg border border-line text-sm text-muted inline-flex items-center gap-1 hover:text-ink"><Braces size={14} />Insert field</button>
              </div>
              {fields && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {MERGE_FIELDS_ALL.map((f) => <button key={f.key} type="button" title={f.label} onClick={() => insert(`{${f.key}}`)} className="h-8 px-2 rounded-lg bg-zinc-100 text-xs font-mono hover:bg-zinc-200">{`{${f.key}}`}</button>)}
                </div>
              )}
              <Textarea id="body" ref={box} rows={d.channel === "email" ? 10 : 5} value={d.body} onChange={(e) => set("body", e.target.value)} disabled={!editable}
                placeholder={d.channel === "sms" ? "Hey {first_name}, we miss you at the gym! …" : "Hi {first_name},\n\n…"} />
              {d.channel === "sms" && <p className="text-xs text-muted mt-1">{rendered.length} characters · {segs} {segs === 1 ? "text" : "texts"} per person. Twilio adds &quot;Reply STOP to opt out&quot; handling automatically.</p>}
              {d.channel === "email" && <p className="text-xs text-muted mt-1">An unsubscribe link is added at the bottom.</p>}
            </div>
          </div>
        </Card>
      </div>

      <div className="space-y-3 lg:sticky lg:top-20">
        <Card>
          <CardHeader title="Preview" subtitle={count?.first ? `As ${count.first} sees it` : "With sample values"} />
          <div className="px-5 pb-5">
            <div className={cn("text-sm whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5", d.channel === "sms" ? "bg-zinc-100 rounded-bl-md" : "border border-line")}>
              {d.channel === "email" && <p className="font-semibold mb-1">{renderTemplate(d.subject || "(no subject)", vars)}</p>}
              {rendered || <span className="text-muted">Your message shows here.</span>}
            </div>
          </div>
        </Card>
        <Card className="p-5 space-y-2" aria-live="polite">
          {seg ? (
            <>
              <p className="text-3xl font-bold tabular-nums">{reach}<span className="text-base font-normal text-muted"> will get it</span></p>
              {count && d.channel === "sms" && count.total > reach && <p className="text-xs text-muted">{count.total - reach} more are in the segment but haven&apos;t agreed to texts (or replied STOP). They&apos;re skipped and listed in the results.</p>}
              {count && d.channel !== "sms" && <p className="text-xs text-muted">People without {d.channel === "email" ? "an email or who unsubscribed" : "the app"} are skipped.</p>}
            </>
          ) : <p className="text-sm text-muted">Pick a segment to see who gets it.</p>}
        </Card>
        {status === "scheduled" && sendAt && (
          <p className="text-sm rounded-xl bg-sky-50 border border-sky-200 px-3 py-2">Scheduled for {new Date(sendAt).toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.</p>
        )}
        {res?.error && <p role="alert" className="text-sm text-red-600">{res.error}</p>}
        {res?.ok && <p className="text-sm text-emerald-700">{res.ok}</p>}
        {editable && (
          <div className="grid gap-2">
            <Button size="lg" disabled={pending || !seg || !d.body.trim()} onClick={() => setConfirmOpen(true)}><Send size={16} />Send now</Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={pending || !d.body.trim()} onClick={() => setTestOpen(true)}><FlaskConical size={16} />Send test</Button>
              <Button variant="outline" disabled={pending || !seg || !d.body.trim()} onClick={() => setSchedOpen(true)}><CalendarClock size={16} />Schedule</Button>
            </div>
            <Button variant="outline" disabled={pending} onClick={() => run(() => saveCampaign(id, d))}>{pending && <Loader2 size={16} className="animate-spin" />}Save draft</Button>
            {status === "scheduled" && <Button variant="outline" disabled={pending} onClick={() => run(() => cancelSchedule(id))}>Unschedule</Button>}
            <Button variant="outline" className="text-red-600" disabled={pending} onClick={() => start(() => deleteCampaign(id))}><Trash2 size={16} />Delete draft</Button>
          </div>
        )}
      </div>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Send it now?">
        <p className="text-sm">This sends {d.channel === "sms" ? "a text" : d.channel === "email" ? "an email" : "a push"} to <b>{reach} {reach === 1 ? "person" : "people"}</b> in &quot;{seg?.name}&quot;. You can&apos;t unsend it.</p>
        {d.channel !== "email" && <p className="text-xs text-muted mt-2">Texts and pushes during quiet hours wait until morning.</p>}
        <div className="mt-4 flex gap-2 justify-end">
          <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
          <Button disabled={pending} onClick={() => run(() => launchCampaign(id, d, null), () => setConfirmOpen(false))}>{pending && <Loader2 size={16} className="animate-spin" />}Send to {reach}</Button>
        </div>
      </Dialog>
      <Dialog open={schedOpen} onClose={() => setSchedOpen(false)} title="Schedule it">
        <Field label="Send on" hint="Your gym's time zone"><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
        {res?.error && <p className="text-sm text-red-600 mt-2">{res.error}</p>}
        <div className="mt-4 flex gap-2 justify-end">
          <Button variant="outline" onClick={() => setSchedOpen(false)}>Cancel</Button>
          <Button disabled={pending || !when} onClick={() => run(() => launchCampaign(id, d, when), () => setSchedOpen(false))}>Schedule</Button>
        </div>
      </Dialog>
      <TestDialog open={testOpen} onClose={() => setTestOpen(false)} me={me} onPick={(pid) => run(() => testCampaign(id, d, pid), () => setTestOpen(false))} pending={pending} res={res} />
    </div>
  );
}

type Hit = { id: string; first_name: string; last_name: string };
function TestDialog({ open, onClose, me, onPick, pending, res }: { open: boolean; onClose: () => void; me: string | null; onPick: (id: string) => void; pending: boolean; res: R }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
    <Dialog open={open} onClose={onClose} title="Send a test">
      <div className="space-y-3">
        {me && <Button size="lg" className="w-full" disabled={pending} onClick={() => onPick(me)}>{pending && <Loader2 size={16} className="animate-spin" />}Send it to me</Button>}
        <p className="text-xs text-muted">Or send it to someone else (for example a test member):</p>
        <Input value={q} placeholder="Search by name" aria-label="Find a person" onChange={(e) => {
          const v = e.target.value; setQ(v);
          if (t.current) clearTimeout(t.current);
          t.current = setTimeout(async () => setHits(v.trim().length >= 2 ? (await searchPeople(v)) as Hit[] : []), 200);
        }} />
        <ul className="divide-y divide-line">{hits.map((h) => <li key={h.id}><button type="button" disabled={pending} onClick={() => onPick(h.id)} className="w-full text-left py-2.5 px-1 hover:bg-zinc-50 rounded-lg">{h.first_name} {h.last_name}</button></li>)}</ul>
        {res?.error && <p role="alert" className="text-sm text-red-600">{res.error}</p>}
      </div>
    </Dialog>
  );
}
