"use client";
import { copyText } from "@/lib/copy";
import { leaveSheetTo } from "@/lib/use-back-close";
import { askText } from "@/components/confirm";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Copy, Check, Loader2, RefreshCw } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Button, Input, Textarea, Field, Select } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { LEAD_SOURCES, INTERESTS, MERGE_FIELDS, smsSegments } from "@/lib/crm-text";
import { cn } from "@/lib/utils";
import { addLead, saveLeadSettings, saveTemplate, rotateLeadKey } from "./actions";
import type { StaffUser } from "@/lib/leads";

type R = { error?: string; ok?: string } | null;

export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" variant="outline" className={className} onClick={async () => { await copyText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check size={16} /> : <Copy size={16} />}{done ? "Copied" : label}
    </Button>
  );
}

export function AddLeadButton({ staff, members, me, startOpen = false }: { staff: StaffUser[]; members: { id: string; name: string }[]; me: string; startOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [source, setSource] = useState("Walk-in");
  const [state, action, pending] = useActionState(async (p: R, fd: FormData) => {
    const r = await addLead(p, fd);
    if (r.leadId && !r.error) { leaveSheetTo(router, `/admin/leads/${r.leadId}`); setOpen(false); }
    return r;
  }, null);
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus size={16} />Add lead</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a lead" wide>
        <form action={action} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name"><Input name="first_name" required autoFocus /></Field>
            <Field label="Last name"><Input name="last_name" /></Field>
            <Field label="Mobile phone"><Input name="phone" type="tel" inputMode="tel" /></Field>
            <Field label="Email"><Input name="email" type="email" /></Field>
            <Field label="Where did they come from?">
              <Select name="source" value={source} onChange={(e) => setSource(e.target.value)}>
                {["Walk-in", "Phone call", ...LEAD_SOURCES.filter((s) => !["Walk-in", "Phone call", "Website form"].includes(s))].map((s) => <option key={s}>{s}</option>)}
              </Select>
            </Field>
            <Field label="Interested in">
              <Select name="interest" defaultValue=""><option value="">Not sure yet</option>{INTERESTS.map((s) => <option key={s}>{s}</option>)}</Select>
            </Field>
            {(source === "Referral" || source === "Bring-a-friend") && (
              <Field label="Referred by" className="col-span-2">
                <Select name="referrer_person_id" defaultValue=""><option value="">Pick a member</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
              </Field>
            )}
            <Field label="Lead owner">
              <Select name="owner_user_id" defaultValue={me}><option value="">Auto-assign</option>{staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}</Select>
            </Field>
          </div>
          <Field label="Goal or note"><Textarea name="goal" rows={2} placeholder="What they want, anything they mentioned" /></Field>
          <div className="space-y-2 text-sm">
            <label className="flex gap-2 items-start"><input type="checkbox" name="sms_opt_in" className="mt-0.5 size-4" />They said it&apos;s OK to text them</label>
            <label className="flex gap-2 items-start"><input type="checkbox" name="email_opt_in" className="mt-0.5 size-4" />They want news and offers by email</label>
            <label className="flex gap-2 items-start"><input type="checkbox" name="send_welcome" className="mt-0.5 size-4" defaultChecked={source !== "Walk-in"} key={source} />Send the welcome text / email now</label>
          </div>
          <Result state={state} />
          <Button size="lg" className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Add lead</Button>
        </form>
      </Dialog>
    </>
  );
}

export function LeadSettingsForm({ staff, rules }: { staff: StaffUser[]; rules: Record<string, unknown> }) {
  const [state, action, pending] = useActionState(saveLeadSettings, null);
  const [mode, setMode] = useState(String(rules.lead_owner_mode ?? "round_robin"));
  const [kind, setKind] = useState(String(rules.referral_reward_kind ?? "credit"));
  const pool = (Array.isArray(rules.lead_owner_pool) ? rules.lead_owner_pool : []) as string[];
  return (
    <form action={action} className="space-y-5">
      <div>
        <p className="text-sm font-medium mb-2">Who gets new leads?</p>
        <div className="grid sm:grid-cols-2 gap-2">
          {[{ v: "round_robin", l: "Take turns", h: "Spread evenly across the team below" }, { v: "fixed", l: "Always one person", h: "Every lead goes to one owner" }].map((o) => (
            <label key={o.v} className={cn("rounded-xl border p-3 cursor-pointer", mode === o.v ? "border-brand bg-brand-soft" : "border-line")}>
              <input type="radio" name="lead_owner_mode" value={o.v} checked={mode === o.v} onChange={() => setMode(o.v)} className="sr-only" />
              <p className="font-semibold text-sm">{o.l}</p><p className="text-xs text-muted">{o.h}</p>
            </label>
          ))}
        </div>
        {mode === "fixed" ? (
          <Field label="Owner" className="mt-3">
            <Select name="lead_owner_user_id" defaultValue={String(rules.lead_owner_user_id ?? "")}>{staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}</Select>
          </Field>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {staff.map((s) => (
              <label key={s.user_id} className="inline-flex items-center gap-2 rounded-full border border-line px-3 h-10 text-sm">
                <input type="checkbox" name="lead_owner_pool" value={s.user_id} defaultChecked={!pool.length || pool.includes(s.user_id)} className="size-4" />{s.name}
              </label>
            ))}
          </div>
        )}
      </div>
      <div>
        <p className="text-sm font-medium mb-2">Referral reward (when a friend joins)</p>
        <div className="grid sm:grid-cols-3 gap-2">
          {[{ v: "credit", l: "Account credit" }, { v: "free_month", l: "A free month" }, { v: "none", l: "No reward" }].map((o) => (
            <label key={o.v} className={cn("rounded-xl border p-3 cursor-pointer text-sm font-semibold", kind === o.v ? "border-brand bg-brand-soft" : "border-line")}>
              <input type="radio" name="referral_reward_kind" value={o.v} checked={kind === o.v} onChange={() => setKind(o.v)} className="sr-only" />{o.l}
            </label>
          ))}
        </div>
        {kind === "credit" && (
          <Field label="Credit amount ($)" className="mt-3 max-w-40"><Input name="referral_reward" inputMode="decimal" defaultValue={((Number(rules.referral_reward_cents ?? 5000)) / 100).toString()} /></Field>
        )}
        {kind === "free_month" && <p className="text-xs text-muted mt-2">They get credit equal to their own monthly price. It comes off their next bill.</p>}
      </div>
      <Result state={state} />
      <Button disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Save</Button>
    </form>
  );
}

const TEMPLATE_LABEL: Record<string, { title: string; when: string }> = {
  lead_welcome: { title: "Welcome (speed to lead)", when: "Within a minute of a new lead, unless they already booked an intro" },
  intro_confirm: { title: "Intro confirmation", when: "Right after an intro is booked" },
  intro_reminder_24h: { title: "Reminder: day before", when: "24 hours before the intro" },
  intro_reminder_2h: { title: "Reminder: 2 hours before", when: "2 hours before the intro" },
  intro_noshow: { title: "Missed intro", when: "When an intro is marked a no-show" },
  referral_reward: { title: "Referral thank-you", when: "When a referred friend joins" },
};

export function TemplateEditor({ t }: { t: { id: string; key: string; channel: string; subject: string | null; body: string; is_active: boolean } }) {
  const [state, action, pending] = useActionState(saveTemplate.bind(null, t.id), null);
  const [body, setBody] = useState(t.body);
  const meta = TEMPLATE_LABEL[t.key] ?? { title: t.key, when: "" };
  return (
    <form action={action} className="rounded-2xl border border-line bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{meta.title} <span className="ml-1 text-xs font-medium rounded-md px-1.5 py-0.5 bg-zinc-100 text-zinc-700">{t.channel === "sms" ? "Text" : "Email"}</span></p>
          <p className="text-xs text-muted">{meta.when}</p>
        </div>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={t.is_active} className="size-4" />On</label>
      </div>
      {t.channel === "email" && <Field label="Subject"><Input name="subject" defaultValue={t.subject ?? ""} /></Field>}
      <Textarea name="body" rows={t.channel === "email" ? 8 : 3} value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <p className="text-xs text-muted">{t.channel === "sms" ? `${body.length} characters · ${smsSegments(body)} text${smsSegments(body) > 1 ? "s" : ""}` : "Plain text. Links become clickable."}</p>
        <div className="flex items-center gap-2"><Result state={state} /><Button size="sm" disabled={pending}>Save</Button></div>
      </div>
    </form>
  );
}

export function MergeFieldHelp() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {MERGE_FIELDS.map((m) => <code key={m.key} title={m.label} className="text-xs rounded-md bg-zinc-100 px-1.5 py-0.5">{`{${m.key}}`}</code>)}
    </div>
  );
}

export function RotateKey() {
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={async () => {
        if (!(await askText("Make a new key? The old link stops working.", "Make new key"))) return;
        setPending(true); const r = await rotateLeadKey(); setMsg(r.ok ?? r.error ?? null); setPending(false); router.refresh();
      }}><RefreshCw size={14} />New key</Button>
      {msg && <span className="text-xs text-muted">{msg}</span>}
    </span>
  );
}
