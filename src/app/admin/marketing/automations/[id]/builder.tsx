"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2, Plus, ArrowUp, ArrowDown, Trash2, Hourglass, Filter, MessageSquareText, Mail, Smartphone, Bell, ListTodo, Tag, MoveRight, Siren, Zap, FlaskConical, Save, Braces, ChevronDown,
} from "lucide-react";
import { Button, Card, Field, Input, Textarea, Select, Badge } from "@/components/ui";
import { Dialog } from "@/components/dialog";
import { Switch } from "../../client";
import { searchPeople } from "@/lib/booking-actions";
import { TRIGGERS, CHECKS, ASSIGNEES, MERGE_FIELDS_ALL, AUTOMATION_FIELDS, stepDays, dayLabel, type Step, type Channel } from "@/lib/comms-text";
import { smsSegments } from "@/lib/crm-text";
import { cn } from "@/lib/utils";
import { saveAutomation, toggleAutomation, testAutomation, deleteAutomation, type AutomationDraft } from "../../actions";

type Opt = { key: string; name: string };
const NEW_STEPS: { label: string; icon: typeof Mail; make: () => Step }[] = [
  { label: "Wait", icon: Hourglass, make: () => ({ type: "wait", days: 1 }) },
  { label: "Only continue if…", icon: Filter, make: () => ({ type: "if", check: "still_member" }) },
  { label: "Send a text", icon: MessageSquareText, make: () => ({ type: "send", channel: "sms", body: "Hi {first_name}! " }) },
  { label: "Send an email", icon: Mail, make: () => ({ type: "send", channel: "email", subject: "", body: "Hi {first_name},\n\n" }) },
  { label: "Send an app message", icon: Smartphone, make: () => ({ type: "send", channel: "app", body: "" }) },
  { label: "Send a push", icon: Bell, make: () => ({ type: "send", channel: "push", body: "" }) },
  { label: "Create a task", icon: ListTodo, make: () => ({ type: "task", title: "", assign: "coach" }) },
  { label: "Add or remove a tag", icon: Tag, make: () => ({ type: "tag", add: "" }) },
  { label: "Move the lead stage", icon: MoveRight, make: () => ({ type: "stage", stage: "contacted" }) },
  { label: "Alert staff", icon: Siren, make: () => ({ type: "notify", to: "managers", body: "" }) },
];

function stepIcon(s: Step) {
  if (s.type === "send") return ({ sms: MessageSquareText, email: Mail, app: Smartphone, push: Bell } as Record<Channel, typeof Mail>)[s.channel];
  return ({ wait: Hourglass, if: Filter, task: ListTodo, tag: Tag, stage: MoveRight, notify: Siren } as Record<string, typeof Mail>)[s.type];
}
function stepTitle(s: Step) {
  if (s.type === "send") return ({ sms: "Send a text", email: "Send an email", app: "Send an app message", push: "Send a push" } as Record<Channel, string>)[s.channel];
  return ({ wait: "Wait", if: "Only continue if", task: "Create a task", tag: "Tag", stage: "Move the lead", notify: "Alert staff" } as Record<string, string>)[s.type];
}

export function AutomationBuilder({ id, enabled, prebuilt, me, draft: d0, stages, tags }: {
  id: string; enabled: boolean; prebuilt: boolean; me: string | null; draft: AutomationDraft; stages: Opt[]; tags: string[];
}) {
  const router = useRouter();
  const [d, setD] = useState<AutomationDraft>(d0);
  const [on, setOn] = useState(enabled);
  const [dirty, setDirty] = useState(false);
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const [openStep, setOpenStep] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const [addAt, setAddAt] = useState<number | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [test, setTest] = useState<{ log: { day: number; did: string }[]; messages: { kind: string; subject: string | null; body: string; status: string; error: string | null }[] } | null>(null);
  const days = stepDays(d.steps);
  const extraFields = AUTOMATION_FIELDS[d.trigger] ?? [];

  const update = (patch: Partial<AutomationDraft>) => { setD((x) => ({ ...x, ...patch })); setDirty(true); };
  const setStep = (i: number, s: Step) => update({ steps: d.steps.map((x, j) => (j === i ? s : x)) });
  const move = (i: number, by: number) => { const a = [...d.steps]; const [s] = a.splice(i, 1); a.splice(i + by, 0, s); update({ steps: a }); };
  const remove = (i: number) => update({ steps: d.steps.filter((_, j) => j !== i) });
  const add = (at: number, s: Step) => { const a = [...d.steps]; a.splice(at, 0, s); update({ steps: a }); setAddAt(null); };
  const save = () => start(async () => { const r = await saveAutomation(id, d); setRes(r); if (!r.error) setDirty(false); router.refresh(); });

  return (
    <div className="grid xl:grid-cols-[1fr_340px] 2xl:grid-cols-[1fr_420px] gap-4 items-start">
      <div className="space-y-3">
        <Card className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <Field label="Name" className="flex-1"><Input value={d.name} onChange={(e) => update({ name: e.target.value })} /></Field>
            <div className="pt-6 flex items-center gap-1">
              <span className={cn("text-sm font-medium", on ? "text-emerald-700" : "text-muted")}>{on ? "On" : "Off"}</span>
              <Switch on={on} label={on ? "Turn off" : "Turn on"} disabled={pending} onChange={(v) => start(async () => {
                if (dirty) { const s = await saveAutomation(id, d); if (s.error) { setRes(s); return; } setDirty(false); }
                setOn(v); const r = await toggleAutomation(id, v); setRes(r); if (r.error) setOn(!v); router.refresh();
              })} />
            </div>
          </div>
          <Field label="Description" hint="A note for your team about what this does."><Textarea rows={2} value={d.description} onChange={(e) => update({ description: e.target.value })} /></Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--brand)]" checked={d.is_marketing} onChange={(e) => update({ is_marketing: e.target.checked })} />
            <span>This is marketing (offers, promotions). Texts wait for quiet hours, and people who unsubscribed from email are skipped.</span>
          </label>
        </Card>

        <ol className="relative">
          <li className="relative pl-14 pb-3">
            <Rail day="Start" icon={Zap} tone="brand" />
            <Card className="p-4 space-y-3 border-brand/40">
              <p className="text-xs font-semibold text-brand-strong">When this happens</p>
              <Select aria-label="Trigger" value={d.trigger} onChange={(e) => update({ trigger: e.target.value, trigger_config: {} })}>
                {[...new Set(TRIGGERS.map((t) => t.group))].map((g) => (
                  <optgroup key={g} label={g}>{TRIGGERS.filter((t) => t.group === g).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</optgroup>
                ))}
              </Select>
              <p className="text-xs text-muted">{TRIGGERS.find((t) => t.key === d.trigger)?.hint}</p>
              {d.trigger === "tag_added" && (
                <Field label="Tag"><Input list="tag-list" value={String(d.trigger_config.tag ?? "")} onChange={(e) => update({ trigger_config: { tag: e.target.value.trim().toLowerCase() } })} placeholder="e.g. bootcamp" /></Field>
              )}
            </Card>
            <AddHere open={addAt === 0} onOpen={() => setAddAt(addAt === 0 ? null : 0)} onPick={(s) => add(0, s)} />
          </li>
          {d.steps.map((s, i) => {
            const Icon = stepIcon(s);
            return (
              <li key={i} className="relative pl-14 pb-2 sm:pb-3">
                <Rail day={s.type === "wait" ? "" : dayLabel(days[i])} icon={Icon} tone={s.type === "wait" ? "muted" : s.type === "if" ? "amber" : "ink"} />
                <Card className={cn("p-4 space-y-3", s.type === "wait" && "bg-zinc-50", s.type === "if" && "border-amber-200 bg-amber-50/50")}>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setOpenStep(openStep === i ? null : i)} aria-expanded={openStep === i}
                      className="sm:hidden flex-1 min-w-0 text-left text-sm font-semibold flex items-center gap-1.5">
                      <span className="truncate">{i + 1}. {stepTitle(s)}</span><ChevronDown size={16} aria-hidden className={cn("shrink-0 text-muted transition-transform", openStep === i && "rotate-180")} />
                    </button>
                    <p className="max-sm:hidden text-sm font-semibold flex-1">{i + 1}. {stepTitle(s)}</p>
                    <div className={cn("flex items-center gap-2", openStep !== i && "max-sm:hidden")}>
                    <IconBtn label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></IconBtn>
                    <IconBtn label="Move down" disabled={i === d.steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></IconBtn>
                    <IconBtn label="Delete step" onClick={() => remove(i)} danger><Trash2 size={16} /></IconBtn>
                    </div>
                  </div>
                  <div className={cn("space-y-3", openStep !== i && "max-sm:hidden")}><StepFields s={s} onChange={(x) => setStep(i, x)} stages={stages} extra={extraFields} /></div>
                </Card>
                <div className={cn(openStep !== i && addAt !== i + 1 && i !== d.steps.length - 1 && "max-sm:hidden")}>
                  <AddHere open={addAt === i + 1} onOpen={() => setAddAt(addAt === i + 1 ? null : i + 1)} onPick={(x) => add(i + 1, x)} />
                </div>
              </li>
            );
          })}
          <li className="relative pl-14"><Rail day="" icon={null} tone="muted" end /><p className="text-sm text-muted py-1">Done. People leave the automation here.</p></li>
        </ol>
        <datalist id="tag-list">{tags.map((t) => <option key={t} value={t} />)}</datalist>
      </div>

      <div className="space-y-3 lg:sticky lg:top-20">
        <Card className="p-5 space-y-3">
          <p className="text-sm">{d.steps.filter((s) => s.type === "send").length} messages over {Math.round(days.at(-1) ?? 0)} days.</p>
          {res?.error && <p role="alert" className="text-sm text-red-600">{res.error}</p>}
          {res?.ok && <p className="text-sm text-emerald-700">{res.ok}</p>}
          <div data-actionbar className="max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--bottom-bar)] max-sm:z-30 max-sm:border-t max-sm:border-line max-sm:bg-surface/95 max-sm:px-4 max-sm:py-3 max-sm:backdrop-blur">
          <Button size="lg" className="w-full" disabled={pending || !dirty} onClick={save}>{pending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}{dirty ? "Save changes" : "Saved"}</Button>
          </div>
          <Button size="lg" variant="outline" className="w-full" disabled={pending} onClick={() => setTestOpen(true)}><FlaskConical size={16} />Test with fast-forward</Button>
          <p className="text-xs text-muted">The test runs every step right now on one person, skipping the waits, and really sends the messages (if texting and email are connected). Use yourself or a test member.</p>
          {!prebuilt && <Button variant="outline" className="w-full text-red-600" disabled={pending} onClick={() => start(() => deleteAutomation(id))}><Trash2 size={16} />Delete automation</Button>}
        </Card>
        {test && (
          <Card className="p-5 space-y-3">
            <p className="font-semibold">Test result</p>
            <ol className="space-y-1.5 text-sm">
              {test.log.map((l, i) => (
                <li key={i} className="flex gap-2"><span className="w-16 shrink-0 text-xs text-muted pt-0.5">{dayLabel(Number(l.day))}</span><span>{l.did}</span></li>
              ))}
            </ol>
            {test.messages.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-line">
                <p className="text-xs font-semibold text-muted">What they got</p>
                {test.messages.map((m, i) => (
                  <div key={i} className="rounded-xl bg-zinc-100 px-3 py-2 text-sm whitespace-pre-wrap">
                    <p className="text-xs text-muted mb-0.5">{m.kind === "text" ? "Text" : m.kind === "email" ? "Email" : m.kind === "app" ? "App" : "Push"} · {m.status === "sent" ? "sent" : `not sent: ${m.error ?? m.status}`}</p>
                    {m.subject && <p className="font-semibold">{m.subject}</p>}{m.body}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>

      <TestPicker open={testOpen} onClose={() => setTestOpen(false)} me={me} pending={pending} onPick={(pid) => start(async () => {
        const r = await testAutomation(id, d, pid);
        if ("error" in r && r.error) { setRes({ error: r.error }); return; }
        setDirty(false);
        setTest(r as never); setTestOpen(false); router.refresh();
      })} />
    </div>
  );
}

function Rail({ day, icon: Icon, tone, end }: { day: string; icon: typeof Mail | null; tone: "brand" | "ink" | "muted" | "amber"; end?: boolean }) {
  return (
    <>
      {!end && <span className="absolute left-[19px] top-10 bottom-0 w-0.5 bg-line" aria-hidden />}
      <span className={cn("absolute left-1.5 top-2 h-8 w-8 rounded-full grid place-items-center",
        tone === "brand" ? "bg-brand text-brand-fg" : tone === "amber" ? "bg-amber-100 text-amber-800" : tone === "muted" ? "bg-zinc-100 text-muted" : "bg-ink text-white")} aria-hidden>
        {Icon ? <Icon size={16} /> : <span className="h-2 w-2 rounded-full bg-zinc-400" />}
      </span>
      {day && <span className="absolute -left-1 top-11 w-12 text-center text-xs font-semibold text-muted leading-tight">{day}</span>}
    </>
  );
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cn("h-10 w-10 grid place-items-center rounded-lg text-muted hover:bg-zinc-100 disabled:opacity-30", danger ? "hover:text-red-600" : "hover:text-ink")}>{children}</button>;
}

function AddHere({ open, onOpen, onPick }: { open: boolean; onOpen: () => void; onPick: (s: Step) => void }) {
  return (
    <div className="mt-2">
      <button type="button" onClick={onOpen} aria-expanded={open} className="h-9 px-3 rounded-full border border-dashed border-zinc-300 text-xs font-medium text-muted hover:text-ink hover:border-zinc-400 inline-flex items-center gap-1"><Plus size={14} />Add step</button>
      {open && (
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {NEW_STEPS.map((n) => <button key={n.label} type="button" onClick={() => onPick(n.make())} className="min-h-11 px-3 rounded-lg border border-line bg-surface text-sm text-left inline-flex items-center gap-2 hover:border-brand"><n.icon size={16} className="text-muted shrink-0" />{n.label}</button>)}
        </div>
      )}
    </div>
  );
}

function StepFields({ s, onChange, stages, extra }: { s: Step; onChange: (s: Step) => void; stages: Opt[]; extra: { key: string; label: string }[] }) {
  const [fields, setFields] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  switch (s.type) {
    case "wait": {
      const unit = s.days ? "days" : s.hours ? "hours" : s.minutes ? "minutes" : "days";
      const n = s.days ?? s.hours ?? s.minutes ?? 1;
      const make = (u: string, v: number): Step => ({ type: "wait", [u]: v });
      return (
        <div className="flex gap-2">
          <Input type="number" min={1} inputMode="numeric" aria-label="How long" value={n} onChange={(e) => onChange(make(unit, Math.max(1, Number(e.target.value) || 1)))} className="w-24" />
          <Select aria-label="Unit" value={unit} onChange={(e) => onChange(make(e.target.value, n))} className="w-36">
            <option value="days">days</option><option value="hours">hours</option><option value="minutes">minutes</option>
          </Select>
        </div>
      );
    }
    case "if": {
      const c = CHECKS.find((x) => x.key === s.check);
      return (
        <div className="space-y-2">
          <Select aria-label="Condition" value={s.check} onChange={(e) => onChange({ type: "if", check: e.target.value })}>
            {CHECKS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </Select>
          {c?.needs === "count_days" && <div className="flex items-center gap-2 text-sm">At least <Input type="number" className="w-20" value={s.count ?? 8} onChange={(e) => onChange({ ...s, count: Number(e.target.value) })} /> times in <Input type="number" className="w-20" value={s.days ?? 30} onChange={(e) => onChange({ ...s, days: Number(e.target.value) })} /> days</div>}
          {c?.needs === "days" && <div className="flex items-center gap-2 text-sm"><Input type="number" className="w-20" value={s.days ?? 7} onChange={(e) => onChange({ ...s, days: Number(e.target.value) })} /> days</div>}
          {c?.needs === "risk" && <Select value={s.value ?? "red"} onChange={(e) => onChange({ ...s, value: e.target.value })}><option value="green">Green</option><option value="yellow">Yellow</option><option value="red">Red</option></Select>}
          {c?.needs === "value" && <Input list="tag-list" value={s.value ?? ""} onChange={(e) => onChange({ ...s, value: e.target.value.trim().toLowerCase() })} placeholder="tag" />}
          <p className="text-xs text-muted">If it isn&apos;t true, the automation stops for this person.</p>
        </div>
      );
    }
    case "send": {
      const all = [...MERGE_FIELDS_ALL, ...extra];
      const insert = (t: string) => {
        const el = box.current; const p = el?.selectionStart ?? s.body.length, q = el?.selectionEnd ?? s.body.length;
        onChange({ ...s, body: s.body.slice(0, p) + t + s.body.slice(q) });
        requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(p + t.length, p + t.length); });
      };
      return (
        <div className="space-y-2">
          <Select aria-label="Channel" value={s.channel} onChange={(e) => onChange({ ...s, channel: e.target.value as Channel })} className="w-48">
            <option value="sms">Text</option><option value="email">Email</option><option value="app">App message</option><option value="push">Push</option>
          </Select>
          {s.channel === "email" && <Input aria-label="Subject" placeholder="Subject" value={s.subject ?? ""} onChange={(e) => onChange({ ...s, subject: e.target.value })} />}
          <Textarea ref={box} aria-label="Message" rows={s.channel === "email" ? 6 : 3} value={s.body} onChange={(e) => onChange({ ...s, body: e.target.value })} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setFields((x) => !x)} className="h-8 px-2 rounded-lg border border-line text-xs text-muted inline-flex items-center gap-1"><Braces size={13} />Fields</button>
            {s.channel === "sms" && <span className="text-xs text-muted">{s.body.length} characters · ~{smsSegments(s.body)} {smsSegments(s.body) === 1 ? "text" : "texts"}</span>}
          </div>
          {fields && <div className="flex flex-wrap gap-1.5">{all.map((f) => <button key={f.key} type="button" title={f.label} onClick={() => insert(`{${f.key}}`)} className="h-7 px-2 rounded-lg bg-zinc-100 text-xs font-mono hover:bg-zinc-200">{`{${f.key}}`}</button>)}</div>}
        </div>
      );
    }
    case "task":
      return (
        <div className="grid md:grid-cols-[1fr_200px_110px] gap-2">
          <Input aria-label="Task" placeholder="e.g. Call to check in" value={s.title} onChange={(e) => onChange({ ...s, title: e.target.value })} />
          <Select aria-label="Who" value={s.assign ?? "owner"} onChange={(e) => onChange({ ...s, assign: e.target.value })}>{ASSIGNEES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</Select>
          <Select aria-label="Due" value={String(s.due_days ?? 0)} onChange={(e) => onChange({ ...s, due_days: Number(e.target.value) })}><option value="0">Due today</option><option value="1">Tomorrow</option><option value="2">In 2 days</option><option value="7">In a week</option></Select>
        </div>
      );
    case "tag":
      return (
        <div className="grid sm:grid-cols-2 gap-2">
          <Field label="Add tag"><Input list="tag-list" value={s.add ?? ""} onChange={(e) => onChange({ ...s, add: e.target.value.trim().toLowerCase() })} /></Field>
          <Field label="Remove tag"><Input list="tag-list" value={s.remove ?? ""} onChange={(e) => onChange({ ...s, remove: e.target.value.trim().toLowerCase() })} /></Field>
        </div>
      );
    case "stage":
      return <Select aria-label="Stage" value={s.stage} onChange={(e) => onChange({ ...s, stage: e.target.value })}>{stages.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select>;
    case "notify":
      return (
        <div className="space-y-2">
          <Select aria-label="Who" value={s.to ?? "managers"} onChange={(e) => onChange({ ...s, to: e.target.value })}>{ASSIGNEES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</Select>
          <Input aria-label="Alert text" placeholder="What should they know?" value={s.body ?? ""} onChange={(e) => onChange({ ...s, body: e.target.value })} />
          <p className="text-xs text-muted">Sent as a push to their phone (if they turned notifications on).</p>
        </div>
      );
  }
}

type Hit = { id: string; first_name: string; last_name: string };
function TestPicker({ open, onClose, me, onPick, pending }: { open: boolean; onClose: () => void; me: string | null; onPick: (id: string) => void; pending: boolean }) {
  const [hits, setHits] = useState<Hit[]>([]);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
    <Dialog open={open} onClose={onClose} title="Test on who?">
      <div className="space-y-3">
        {me && <Button size="lg" className="w-full" disabled={pending} onClick={() => onPick(me)}>{pending && <Loader2 size={16} className="animate-spin" />}Test on me</Button>}
        <Input placeholder="Or search for a test member" aria-label="Find a person" onChange={(e) => {
          const v = e.target.value; if (t.current) clearTimeout(t.current);
          t.current = setTimeout(async () => setHits(v.trim().length >= 2 ? (await searchPeople(v)) as Hit[] : []), 200);
        }} />
        <ul className="divide-y divide-line">{hits.map((h) => (
          <li key={h.id}><button type="button" disabled={pending} onClick={() => onPick(h.id)} className="w-full text-left py-2.5 px-1 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-2">{h.first_name} {h.last_name}{pending && <Loader2 size={14} className="animate-spin" />}</button></li>
        ))}</ul>
        <p className="text-xs text-muted"><Badge tone="violet">Test</Badge> runs are labeled so they don&apos;t count in your results.</p>
      </div>
    </Dialog>
  );
}


