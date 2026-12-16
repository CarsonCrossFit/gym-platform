"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { CallButton } from "@/components/call-button";
import { useRouter } from "next/navigation";
import { Phone, MessageSquareText, Mail, StickyNote, CalendarClock, Loader2, Check, X, CalendarPlus, RotateCcw } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Button, Select, Textarea, Input, Field } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { LOST_REASONS, INTERESTS, LEAD_SOURCES, BEST_TIMES } from "@/lib/crm-text";
import { addDays, fmtTime, fmtDay, fmtYmd } from "@/lib/time";
import { cn, money } from "@/lib/utils";
import {
  moveLead, logContact, sendMessage, setFollowUp, recordOffer, markIntro, bookIntroFor, cancelIntro, introSlots, assignOwner, updateLeadInfo,
} from "../actions";
import type { Stage, StaffUser } from "@/lib/leads";

type R = { error?: string; ok?: string } | null;

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [res, setRes] = useState<R>(null);
  const run = (fn: () => Promise<R>) => start(async () => { const r = await fn(); setRes(r); router.refresh(); });
  return { pending, res, setRes, run };
}

export function StagePicker({ leadId, stage, stages }: { leadId: string; stage: string; stages: Stage[] }) {
  const { pending, res, run } = useAct();
  const [lost, setLost] = useState(false);
  return (
    <div className="flex items-center gap-2">
      {pending && <Loader2 size={16} className="animate-spin text-muted" />}
      <Select aria-label="Stage" value={stage} className="h-9 w-44" onChange={(e) => {
        const v = e.target.value;
        if (v === "lost") setLost(true); else run(() => moveLead(leadId, v));
      }}>
        {stages.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
      </Select>
      {res?.error && <span className="text-xs text-red-600">{res.error}</span>}
      <LostDialog open={lost} onClose={() => setLost(false)} onPick={(r) => { setLost(false); run(() => moveLead(leadId, "lost", r)); }} />
    </div>
  );
}

function LostDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (r: string) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Why didn't they join?">
      <div className="grid grid-cols-2 gap-2">
        {LOST_REASONS.map((r) => <button key={r} type="button" onClick={() => onPick(r)} className="min-h-11 px-3 rounded-lg border border-line text-sm font-medium text-left hover:border-brand">{r}</button>)}
      </div>
    </Dialog>
  );
}

export function Reopen({ leadId }: { leadId: string }) {
  const { pending, run } = useAct();
  return <Button variant="outline" disabled={pending} onClick={() => run(() => moveLead(leadId, "new"))}><RotateCcw size={16} />Reopen lead</Button>;
}

export function OwnerSelect({ leadId, value, staff }: { leadId: string; value: string | null; staff: StaffUser[] }) {
  const { pending, run } = useAct();
  return (
    <Select aria-label="Lead owner" value={value ?? ""} disabled={pending} className="h-9 w-40" onChange={(e) => run(() => assignOwner(leadId, e.target.value || null))}>
      <option value="">No owner</option>
      {staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}
    </Select>
  );
}

export function QuickActions({ personId, firstName, phone, email, smsOk, followUp, today }: {
  personId: string; firstName: string; phone: string | null; email: string | null; smsOk: boolean; followUp: string | null; today: string;
}) {
  const [open, setOpen] = useState<null | "call" | "text" | "email" | "note" | "follow">(null);
  const { pending, res, setRes, run } = useAct();
  const [note, setNote] = useState("");
  const [subject, setSubject] = useState("");
  const [date, setDate] = useState(addDays(today, 1));
  const close = () => { setOpen(null); setNote(""); setSubject(""); };
  const btn = "flex flex-col items-center justify-center gap-1 min-h-16 rounded-xl border border-line bg-surface text-xs font-semibold hover:border-brand active:scale-[.98] transition";
  const fuLabel = followUp ? (followUp < today ? "Overdue" : followUp === today ? "Today" : fmtYmd(followUp, { month: "short", day: "numeric" })) : null;
  return (
    <>
      <div className="grid grid-cols-5 gap-2">
        <button className={btn} onClick={() => { setRes(null); setOpen("call"); }}><Phone size={18} />Log call</button>
        <button className={btn} onClick={() => { setRes(null); setOpen("text"); }}><MessageSquareText size={18} />Text</button>
        <button className={btn} onClick={() => { setRes(null); setOpen("email"); }}><Mail size={18} />Email</button>
        <button className={btn} onClick={() => { setRes(null); setOpen("note"); }}><StickyNote size={18} />Note</button>
        <button className={cn(btn, followUp && followUp < today && "border-red-300 text-red-700")} onClick={() => { setRes(null); setOpen("follow"); }}><CalendarClock size={18} />{fuLabel ? `Follow-up: ${fuLabel}` : "Follow-up"}</button>
      </div>
      {res?.ok && !open && <p role="status" className="mt-2 text-sm text-emerald-700">{res.ok}</p>}

      <Dialog open={open === "call"} onClose={close} title={`Call ${firstName}`}>
        <CallButton personId={personId} name={firstName} phone={phone} className="flex w-full items-center justify-center gap-2 h-12 rounded-lg border border-line-strong bg-surface text-ink font-medium hover:bg-subtle mb-4"><Phone size={18} />Call {phone}</CallButton>
        <Field label="Note (optional)"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you talk about?" /></Field>
        <p className="text-sm font-medium mt-3 mb-2">How did it go?</p>
        <div className="grid grid-cols-3 gap-2">
          {[{ v: "reached", l: "Talked" }, { v: "voicemail", l: "Voicemail" }, { v: "no_answer", l: "No answer" }].map((o) => (
            <Button key={o.v} variant="outline" size="lg" disabled={pending} onClick={() => run(async () => { const r = await logContact(personId, "call", note || (o.v === "reached" ? "Call" : o.l), o.v); if (!r.error) close(); return r; })}>{o.l}</Button>
          ))}
        </div>
        <Result state={res} />
      </Dialog>

      <Dialog open={open === "text" || open === "email"} onClose={close} title={open === "email" ? `Email ${firstName}` : `Text ${firstName}`}>
        {open === "text" && !smsOk && <p className="mb-3 rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">{firstName} hasn&apos;t agreed to texts yet. Call first, or text from your phone only if they asked you to.</p>}
        {open === "email" && <Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>}
        <Field label="Message" className="mt-3"><Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Hi ${firstName}, …`} /></Field>
        <div className="grid gap-2 mt-4">
          <Button size="lg" disabled={pending || !note.trim()} onClick={() => run(async () => { const r = await sendMessage(personId, open === "email" ? "email" : "sms", note, subject); if (!r.error) close(); return r; })}>
            {pending && <Loader2 size={16} className="animate-spin" />}Send from the gym
          </Button>
          {(open === "text" ? phone : email) && (
            <a className="text-center text-sm underline text-muted py-2" onClick={() => run(async () => { const r = await logContact(personId, open === "email" ? "email" : "text", subject ? `${subject}\n\n${note}` : note || "Sent from my phone", "sent"); close(); return r; })}
              href={open === "text" ? `sms:${phone}${note ? `?&body=${encodeURIComponent(note)}` : ""}` : `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(note)}`}>
              {open === "text" ? "Text from my phone instead (and log it)" : "Email from my phone instead (and log it)"}
            </a>
          )}
        </div>
        <Result state={res} />
      </Dialog>

      <Dialog open={open === "note"} onClose={close} title="Add a note">
        <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        <Button size="lg" className="w-full mt-3" disabled={pending || !note.trim()} onClick={() => run(async () => { const r = await logContact(personId, "note", note); if (!r.error) close(); return r; })}>Save note</Button>
        <Result state={res} />
      </Dialog>

      <Dialog open={open === "follow"} onClose={close} title="When should someone follow up?">
        <div className="grid grid-cols-2 gap-2">
          {[{ l: "Today", d: today }, { l: "Tomorrow", d: addDays(today, 1) }, { l: "In 2 days", d: addDays(today, 2) }, { l: "Next week", d: addDays(today, 7) }].map((o) => (
            <Button key={o.l} variant="outline" size="lg" disabled={pending} onClick={() => run(async () => { const r = await setFollowUp(personId, o.d, note || undefined); if (!r.error) close(); return r; })}>{o.l}</Button>
          ))}
        </div>
        <div className="flex gap-2 mt-3">
          <Input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
          <Button variant="outline" disabled={pending || !date} onClick={() => run(async () => { const r = await setFollowUp(personId, date, note || undefined); if (!r.error) close(); return r; })}>Set</Button>
        </div>
        <Field label="What to do (optional)" className="mt-3"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Ask if Tuesday works" /></Field>
        {followUp && <button className="mt-3 text-sm underline text-muted" onClick={() => run(async () => { const r = await setFollowUp(personId, null); close(); return r; })}>Clear follow-up</button>}
        <Result state={res} />
      </Dialog>
    </>
  );
}

type Slot = { starts_at: string; available: boolean; reason: string | null };

export function IntroPanel({ personId, firstName, tz, today, resources, intro }: {
  personId: string; firstName: string; tz: string; today: string; resources: { id: string; name: string }[];
  intro: { id: string; starts_at: string; status: string; name: string } | null;
}) {
  const { pending, res, run } = useAct();
  const [picking, setPicking] = useState(false);
  const upcoming = intro && intro.status === "booked";
  const past = intro && new Date(intro.starts_at).getTime() < Date.now();
  if (upcoming && !picking) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <CalendarClock className="text-violet-600" />
          <div className="flex-1"><p className="font-semibold">Intro {fmtDay(intro.starts_at, tz)} at {fmtTime(intro.starts_at, tz)}</p><p className="text-sm text-muted">{past ? "How did it go?" : "Confirmation sent. Reminders go out the day before and 2 hours before."}</p></div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Button size="lg" disabled={pending} onClick={() => run(() => markIntro(intro.id, "attended"))}><Check size={16} />Showed up</Button>
          <Button size="lg" variant="outline" disabled={pending} onClick={() => run(() => markIntro(intro.id, "no_show"))}><X size={16} />No-show</Button>
          <Button size="lg" variant="outline" disabled={pending} onClick={() => setPicking(true)}>Reschedule</Button>
          <Button size="lg" variant="ghost" disabled={pending} onClick={() => run(() => cancelIntro(intro.id))}>Cancel intro</Button>
        </div>
        <Result state={res} />
      </div>
    );
  }
  if (!resources.length) return <p className="text-sm text-muted">Add an appointment type that anyone can book (Settings &gt; Class &amp; appointment types) to book intros here.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm">{intro?.status === "no_show" ? `${firstName} missed their intro. Book a new time:` : `Book ${firstName}'s free intro:`}</p>
      <IntroPicker resources={resources} tz={tz} today={today} pending={pending} onBook={(r, at) => run(async () => { const x = await bookIntroFor(personId, r, at); if (!x.error) setPicking(false); return x; })} />
      {picking && <button className="text-sm underline text-muted" onClick={() => setPicking(false)}>Keep the current time</button>}
      <Result state={res} />
    </div>
  );
}

function IntroPicker({ resources, tz, today, pending, onBook }: { resources: { id: string; name: string }[]; tz: string; today: string; pending: boolean; onBook: (r: string, at: string) => void }) {
  const [res, setRes] = useState(resources[0].id);
  const [day, setDay] = useState(today);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  useEffect(() => {
    let live = true;
    introSlots(res, day).then((s) => { if (live) setSlots(s); });
    return () => { live = false; };
  }, [res, day]);
  const days = Array.from({ length: 10 }, (_, i) => addDays(today, i));
  return (
    <div>
      {resources.length > 1 && <Select value={res} onChange={(e) => { setSlots(null); setRes(e.target.value); }} className="mb-2 w-56">{resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {days.map((d) => (
          <button key={d} type="button" onClick={() => { setSlots(null); setDay(d); }} aria-pressed={day === d}
            className={cn("shrink-0 w-14 h-14 rounded-lg border flex flex-col items-center justify-center text-xs", day === d ? "border-brand bg-brand text-brand-fg" : "border-line bg-surface")}>
            <span>{fmtYmd(d, { weekday: "short" })}</span><span className="text-base font-semibold">{fmtYmd(d, { day: "numeric" })}</span>
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 sm:grid-cols-5 gap-2 min-h-12">
        {slots == null ? <p className="col-span-full text-sm text-muted py-3"><Loader2 size={14} className="inline animate-spin mr-1" />Loading times…</p>
          : slots.filter((s) => s.available).length === 0 ? <p className="col-span-full text-sm text-muted py-3">No open times this day.</p>
          : slots.filter((s) => s.available).map((s) => (
            <Button key={s.starts_at} variant="outline" disabled={pending} onClick={() => onBook(res, s.starts_at)} className="tabular-nums"><CalendarPlus size={14} />{fmtTime(s.starts_at, tz)}</Button>
          ))}
      </div>
    </div>
  );
}

export function OfferPanel({ leadId, plans, current, note: initialNote, firstName }: { leadId: string; plans: { id: string; name: string; price_cents: number; interval: string | null }[]; current: string | null; note: string | null; firstName: string }) {
  const { pending, res, run } = useAct();
  const [plan, setPlan] = useState(current ?? "");
  const [note, setNote] = useState(initialNote ?? "");
  const [lost, setLost] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm">What did you offer {firstName}, and what did they say?</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Plan offered"><Select value={plan} onChange={(e) => setPlan(e.target.value)}><option value="">Pick a plan</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price_cents)}{p.interval && p.interval !== "once" ? `/${p.interval}` : ""}</option>)}</Select></Field>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. wants to start in January" /></Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button size="lg" disabled={pending} onClick={() => run(() => recordOffer(leadId, plan || null, "joined", note))}>Said yes</Button>
        <Button size="lg" variant="outline" disabled={pending} onClick={() => run(() => recordOffer(leadId, plan || null, "thinking", note))}>Thinking</Button>
        <Button size="lg" variant="outline" disabled={pending} onClick={() => setLost(true)}>Not now</Button>
      </div>
      <p className="text-xs text-muted">Said yes? Tap <b>Sign them up</b> at the top to take payment. The lead moves to Won when the membership starts.</p>
      <Result state={res} />
      <LostDialog open={lost} onClose={() => setLost(false)} onPick={(r) => { setLost(false); run(() => recordOffer(leadId, plan || null, "not_now", note, r)); }} />
    </div>
  );
}

export function LeadInfoForm({ leadId, interest, goal, source, bestTime }: { leadId: string; interest: string | null; goal: string | null; source: string | null; bestTime: string | null }) {
  const [state, action, pending] = useActionState(updateLeadInfo.bind(null, leadId), null);
  return (
    <form action={action} className="space-y-3">
      <Field label="Interested in"><Select name="interest" defaultValue={interest ?? ""}><option value="">Not sure yet</option>{[...new Set([...(interest ? [interest] : []), ...INTERESTS])].map((s) => <option key={s}>{s}</option>)}</Select></Field>
      <Field label="Goal"><Textarea name="goal" rows={2} defaultValue={goal ?? ""} /></Field>
      <Field label="Best time to reach"><Select name="best_time" defaultValue={bestTime ?? ""}><option value="">–</option>{[...new Set([...(bestTime ? [bestTime] : []), ...BEST_TIMES])].map((s) => <option key={s}>{s}</option>)}</Select></Field>
      <Field label="Source"><Select name="source" defaultValue={source ?? ""}>{[...new Set([...(source ? [source] : []), ...LEAD_SOURCES])].map((s) => <option key={s}>{s}</option>)}</Select></Field>
      <div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={pending}>Save</Button><Result state={state} /></div>
    </form>
  );
}
