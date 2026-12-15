"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Input, Select, Textarea, Toggle, Badge } from "@/components/ui";
import { SubmitButton, FormActions } from "@/components/form-bits";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { hhmmLabel, DAY_SHORT } from "@/lib/time";
import { cn } from "@/lib/utils";
import { COLOR_CHOICES, STATUS_LABEL, BOOKING_LABEL, BOOKING_SHORT, LOCKED_KEYS, statusOf, asBooking, type Status, type Booking } from "@/lib/event-types";
import type { Program } from "@/lib/types";
import { saveProgram, removeProgram, saveAppointmentType, removeAppointmentType } from "./actions";
import { ChevronDown, Plus, Trash2 } from "lucide-react";

type R = { error?: string; ok?: string } | null;
type Usage = Record<string, { classes: number; workouts: number; plans: number; appts: number }>;

/* ------------------------------ small pickers ------------------------------ */
function ColorPicker({ value, name = "color" }: { value: string; name?: string }) {
  const choices = COLOR_CHOICES.includes(value) ? COLOR_CHOICES : [value, ...COLOR_CHOICES];
  return (
    <fieldset>
      <legend className="text-sm font-medium mb-1.5">Color</legend>
      <div className="flex flex-wrap gap-1" data-testid="color-picker">
        {choices.map((c) => (
          <label key={c} className="relative grid h-11 w-11 place-items-center cursor-pointer" title={c}>
            <input type="radio" name={name} value={c} defaultChecked={c === value} className="peer sr-only" />
            <span className="h-7 w-7 rounded-full ring-2 ring-transparent ring-offset-2 ring-offset-surface peer-checked:ring-ink peer-focus-visible:ring-brand" style={{ background: c }} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function StatusPicker({ value, kind }: { value: Status; kind: "class" | "appointment" }) {
  const hint: Record<Status, string> = kind === "class"
    ? { on: "On the schedule and in the app.", soon: "Members see it as Coming soon. You can still add classes.", off: "Hidden everywhere. Past classes and workouts are kept." }
    : { on: "Plans can include it.", soon: "Members see it as Coming soon.", off: "Hidden from plans and the app." };
  const [v, setV] = useState(value);
  return (
    <fieldset>
      <legend className="text-sm font-medium mb-1.5">Status</legend>
      <div className="inline-flex rounded-lg border border-line-strong p-0.5" role="radiogroup">
        {(["on", "soon", "off"] as Status[]).map((s) => (
          <label key={s} className={cn("min-h-10 px-3 grid place-items-center rounded-md text-sm font-medium cursor-pointer", v === s ? "bg-ink text-white" : "text-muted hover:text-ink")}>
            <input type="radio" name="status" value={s} checked={v === s} onChange={() => setV(s)} className="sr-only" />{STATUS_LABEL[s]}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">{hint[v]}</p>
    </fieldset>
  );
}

/* ------------------------- class types and services ------------------------ */
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
function usageLine(u: Usage[string] | undefined, kind: "class" | "appointment") {
  if (!u) return "Not used yet";
  const bits = kind === "class"
    ? [u.classes && `${u.classes} weekly class${u.classes === 1 ? "" : "es"}`, u.workouts && plural(u.workouts, "workout"), u.plans && `on ${plural(u.plans, "plan")}`]
    : [u.appts && plural(u.appts, "appointment type"), u.plans && `on ${plural(u.plans, "plan")}`];
  return bits.filter(Boolean).join(" · ") || "Not used yet";
}

export function ProgramList({ kind, items, usage }: { kind: "class" | "appointment"; items: Program[]; usage: Usage }) {
  const [adding, setAdding] = useState(false);
  const what = kind === "class" ? "class type" : "service";
  return (
    <div className="space-y-3" data-testid={kind === "class" ? "class-types" : "services"}>
      <p className="text-sm text-muted">
        {kind === "class"
          ? "Group classes on your schedule, like CrossFit, Strength & Conditioning or Comp Class. Each class you add to the schedule picks one."
          : "Things a plan can include that people book by appointment, like Personal Training or the Recovery Room. Appointment types that need a plan point at one of these."}
      </p>
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {items.map((p) => <ProgramRow key={p.key} p={p} kind={kind} usage={usageLine(usage[p.key], kind)} used={!!usage[p.key]} />)}
          {!items.length && <li className="px-5 py-4 text-sm text-muted">None yet.</li>}
        </ul>
      </Card>
      {adding
        ? <Card><ProgramForm kind={kind} onDone={() => setAdding(false)} /></Card>
        : <Button variant="outline" className="w-full" onClick={() => setAdding(true)} data-testid={`add-${kind}`}><Plus size={16} />Add a {what}</Button>}
    </div>
  );
}

function ProgramRow({ p, kind, usage, used }: { p: Program; kind: "class" | "appointment"; usage: string; used: boolean }) {
  const [open, setOpen] = useState(false);
  const st = statusOf(p);
  return (
    <li data-type-row={p.key}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full min-h-14 px-5 py-2.5 flex items-center gap-3 text-left hover:bg-subtle">
        <span className="h-3.5 w-3.5 rounded-full shrink-0" style={{ background: p.color ?? undefined }} />
        <span className="flex-1 min-w-0">
          <span className="block font-medium truncate">{p.name}</span>
          <span className="block text-xs text-muted truncate">{usage}</span>
        </span>
        {st !== "on" && <Badge tone={st === "soon" ? "yellow" : "gray"}>{STATUS_LABEL[st]}</Badge>}
        <ChevronDown size={16} className={cn("text-muted transition shrink-0", open && "rotate-180")} />
      </button>
      {open && <div className="border-t border-line bg-subtle/40"><ProgramForm kind={kind} p={p} used={used} onDone={() => setOpen(false)} /></div>}
    </li>
  );
}

function ProgramForm({ kind, p, used, onDone }: { kind: "class" | "appointment"; p?: Program; used?: boolean; onDone: () => void }) {
  const router = useRouter();
  const [removing, startRemove] = useTransition();
  const [state, action] = useActionState(async (prev: R, fd: FormData) => {
    const r = await saveProgram(p?.key ?? null, kind, prev, fd);
    if (r?.ok) { toast(r.ok); onDone(); router.refresh(); }
    return r;
  }, null);
  const what = kind === "class" ? "class type" : "service";
  // ask first, outside the transition (a dialog opened inside a pending transition wouldn't show until it ends)
  const remove = async () => {
    if (!p || !(await ask({ title: `Remove ${p.name}?`, body: `It disappears from your list of ${what}s.`, confirm: "Remove", danger: true }))) return;
    startRemove(async () => {
      const r = await removeProgram(p.key);
      if (r?.error) toast(r.error, { tone: "error" }); else { toast(r?.ok ?? "Removed."); router.refresh(); }
    });
  };
  return (
    <form action={action} className="p-5 space-y-4" data-testid={p ? `edit-${p.key}` : `new-${kind}`}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name"><Input name="name" defaultValue={p?.name ?? ""} maxLength={40} required placeholder={kind === "class" ? "Strength & Conditioning" : "Massage"} /></Field>
        <StatusPicker value={p ? statusOf(p) : "on"} kind={kind} />
      </div>
      <ColorPicker value={p?.color ?? COLOR_CHOICES[0]} />
      <Field label="What members see" hint="One line on the member app and your public programs page."><Textarea name="blurb" defaultValue={p?.blurb ?? ""} maxLength={160} className="min-h-16" placeholder={kind === "class" ? "Barbell strength plus a short, hard finisher." : "One-on-one sessions built around your goals."} /></Field>
      {kind === "class" && <Toggle name="workouts" defaultChecked={p ? (p.workouts ?? p.key !== "open_gym") : true} label="Has daily workouts" hint="Shows under Workouts so you can post programming for it, and on the member Workout tab." />}
      <FormActions state={state} sticky={false}>
        <SubmitButton>{p ? "Save" : `Add ${what}`}</SubmitButton>
        {!p && <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>}
        {p && !LOCKED_KEYS.includes(p.key) && (
          <Button type="button" variant="ghost" onClick={remove} disabled={removing} title={used ? "In use: set it to Off to hide it" : undefined} className="text-red-700 sm:ml-auto">
            <Trash2 size={16} />Remove
          </Button>
        )}
      </FormActions>
    </form>
  );
}

/* ------------------------------ appointment types ------------------------------ */
export type ApptType = {
  id: string; kind: string; name: string; description: string | null; color: string | null; booking: Booking; plan_key: string | null;
  staff_person_id: string | null; slot_minutes: number; buffer_minutes: number; min_notice_minutes: number; max_per_day: number;
  hours: Record<string, string[][]> | null; is_active: boolean;
};
const KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function AppointmentTypes({ items, coaches, services }: { items: ApptType[]; coaches: { id: string; name: string }[]; services: { key: string; name: string }[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-3" data-testid="appointment-types">
      <p className="text-sm text-muted">Things people book by picking a time, like Personal Training, Goal Setting, Athlete Check In or an intro. Each one has its own length, hours and who can book it.</p>
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {items.map((r) => <ApptRow key={r.id} r={r} coaches={coaches} services={services} />)}
          {!items.length && <li className="px-5 py-4 text-sm text-muted">None yet.</li>}
        </ul>
      </Card>
      {adding
        ? <Card><ApptForm coaches={coaches} services={services} onDone={() => setAdding(false)} /></Card>
        : <Button variant="outline" className="w-full" onClick={() => setAdding(true)} data-testid="add-appointment"><Plus size={16} />Add an appointment type</Button>}
    </div>
  );
}

function ApptRow({ r, coaches, services }: { r: ApptType; coaches: { id: string; name: string }[]; services: { key: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const svc = r.booking === "plan" ? services.find((s) => s.key === r.plan_key)?.name : null;
  return (
    <li data-appt-row={r.name}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full min-h-14 px-5 py-2.5 flex items-center gap-3 text-left hover:bg-subtle">
        <span className="h-3.5 w-3.5 rounded-full shrink-0" style={{ background: r.color ?? "#64748b" }} />
        <span className="flex-1 min-w-0">
          <span className="block font-medium truncate">{r.name}</span>
          <span className="block text-xs text-muted truncate">{r.slot_minutes} min · {svc ? `on plans with ${svc}` : BOOKING_SHORT[r.booking]}{r.hours ? " · own hours" : ""}</span>
        </span>
        {!r.is_active && <Badge tone="gray">Off</Badge>}
        <ChevronDown size={16} className={cn("text-muted transition shrink-0", open && "rotate-180")} />
      </button>
      {open && <div className="border-t border-line bg-subtle/40"><ApptForm r={r} coaches={coaches} services={services} onDone={() => setOpen(false)} /></div>}
    </li>
  );
}

function ApptForm({ r, coaches, services, onDone }: { r?: ApptType; coaches: { id: string; name: string }[]; services: { key: string; name: string }[]; onDone: () => void }) {
  const router = useRouter();
  const [removing, startRemove] = useTransition();
  const [booking, setBooking] = useState<Booking>(r?.booking ?? "members");
  const [gymHours, setGymHours] = useState(!r || !r.hours);
  const [state, action] = useActionState(async (prev: R, fd: FormData) => {
    const res = await saveAppointmentType(r?.id ?? null, prev, fd);
    if (res?.ok) { toast(res.ok); onDone(); router.refresh(); }
    return res;
  }, null);
  const hrs = (k: string) => (r?.hours?.[k] ?? []).map((w) => `${hhmmLabel(w[0])}-${hhmmLabel(w[1])}`.replace(/:00/g, "").replace(/ /g, "").toLowerCase()).join(", ");
  const remove = async () => {
    if (!r || !(await ask({ title: `Remove ${r.name}?`, body: "Only types nobody has booked can be removed. Others can be turned off.", confirm: "Remove", danger: true }))) return;
    startRemove(async () => {
      const res = await removeAppointmentType(r.id);
      if (res?.error) toast(res.error, { tone: "error" }); else { toast(res?.ok ?? "Removed."); router.refresh(); }
    });
  };
  return (
    <form action={action} className="p-5 space-y-4" data-testid={r ? `edit-appt` : "new-appointment"}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name"><Input name="name" defaultValue={r?.name ?? ""} maxLength={60} required placeholder="Goal Setting" /></Field>
        <Field label="Who can book it">
          <Select name="booking" value={booking} onChange={(e) => setBooking(asBooking(e.target.value))}>
            {(Object.keys(BOOKING_LABEL) as Booking[]).map((b) => <option key={b} value={b}>{BOOKING_LABEL[b]}</option>)}
          </Select>
        </Field>
      </div>
      <p className="-mt-2 text-xs text-muted">
        {booking === "anyone" ? "Shows on your intro page and to people who aren't members yet. No waiver needed to book."
          : booking === "members" ? "Any member can book it in the app."
          : booking === "plan" ? "Members book it in the app when their plan includes the service below. Others are asked to talk to the front desk."
          : "Members don't see it. Staff book it for them from Schedule > Appointments."}
      </p>
      {booking === "plan" && (
        <Field label="Included on plans as" hint="Tick this service on a plan to include it.">
          <Select name="plan_key" defaultValue={r?.plan_key ?? ""}>
            {services.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
            <option value="__new">A new service with this name</option>
          </Select>
        </Field>
      )}
      <ColorPicker value={r?.color ?? COLOR_CHOICES[1]} />
      <Field label="Description (people see it when booking)"><Textarea name="description" defaultValue={r?.description ?? ""} maxLength={300} className="min-h-16" /></Field>
      <Field label="Coach or staff (optional)" hint="Gets a notice when someone books, and isn't offered while coaching a class.">
        <Select name="staff_person_id" defaultValue={r?.staff_person_id ?? ""}><option value="">Anyone / none</option>{coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Length (min)"><Input name="slot_minutes" type="number" min={5} max={240} defaultValue={r?.slot_minutes ?? 30} /></Field>
        <Field label="Reset time after (min)" hint="Cleaning, sauna cool-down"><Input name="buffer_minutes" type="number" min={0} defaultValue={r?.buffer_minutes ?? 0} /></Field>
        <Field label="Book at least (min) ahead"><Input name="min_notice_minutes" type="number" min={0} defaultValue={r?.min_notice_minutes ?? 60} /></Field>
        <Field label="Max per person per day"><Input name="max_per_day" type="number" min={1} defaultValue={r?.max_per_day ?? 1} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm min-h-11"><input type="checkbox" name="use_gym_hours" checked={gymHours} onChange={(e) => setGymHours(e.target.checked)} />Available whenever the gym is open</label>
      {!gymHours && (
        <div className="space-y-1.5">
          {KEYS.map((k, i) => (
            <div key={k} className="flex items-center gap-2"><span className="w-10 text-sm text-muted">{DAY_SHORT[i]}</span><Input name={`hours_${k}`} defaultValue={hrs(k)} placeholder="6am-10am, 4pm-7pm" aria-label={`${DAY_SHORT[i]} hours`} className="h-10" /></div>
          ))}
        </div>
      )}
      <Toggle name="is_active" defaultChecked={r?.is_active ?? true} label="Open for booking" />
      <FormActions state={state} sticky={false}>
        <SubmitButton>{r ? "Save" : "Add appointment type"}</SubmitButton>
        {!r && <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>}
        {r && <Button type="button" variant="ghost" onClick={remove} disabled={removing} className="text-red-700 sm:ml-auto"><Trash2 size={16} />Remove</Button>}
      </FormActions>
    </form>
  );
}
