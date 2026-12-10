"use client";
import { MoreMenu } from "@/components/more-menu";
import { askText } from "@/components/confirm";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Dialog } from "@/components/dialog";
import { Button, Input, Select, Field, Toggle, Textarea, Badge, Card } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { parseTimes, hhmmLabel, DAY_SHORT } from "@/lib/time";
import { cn } from "@/lib/utils";
import { addTemplates, updateTemplate, endTemplate, addOneOff, addClosure, removeClosure, coverSub, saveResource, copyDay } from "./actions";
import { Plus, CalendarPlus, Ban, Copy, Pencil, Trash2, ChevronDown, MonitorSmartphone } from "lucide-react";

type R = { error?: string; ok?: string } | null;
type Coach = { id: string; name: string; first: string };
type Program = { key: string; name: string; coming_soon?: boolean };

const CLASS_PROGRAMS = (ps: Program[]) => ps.filter((p) => !["pt", "recovery", "nutrition"].includes(p.key));

function CoachPicker({ coaches, selected = [] }: { coaches: Coach[]; selected?: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {coaches.length === 0 && <p className="text-sm text-muted">No coaches yet. Tag people as “coach” or invite staff.</p>}
      {coaches.map((c) => (
        <label key={c.id} className="cursor-pointer">
          <input type="checkbox" name="coach_ids" value={c.id} defaultChecked={selected.includes(c.id)} className="peer sr-only" />
          <span className="inline-flex h-9 items-center rounded-xl border border-line px-3 text-sm peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:text-brand-strong peer-focus-visible:ring-4 ring-brand">{c.name.replace(/ \(sample\)$/, "")}</span>
        </label>
      ))}
    </div>
  );
}

function DayPicker({ name = "days", defaults = [1, 2, 3, 4, 5] }: { name?: string; defaults?: number[] }) {
  return (
    <div className="grid grid-cols-7 gap-1">
      {DAY_SHORT.map((d, i) => (
        <label key={d} className="cursor-pointer">
          <input type="checkbox" name={name} value={i + 1} defaultChecked={defaults.includes(i + 1)} className="peer sr-only" />
          <span className="flex h-10 items-center justify-center rounded-xl border border-line text-sm font-medium peer-checked:border-brand peer-checked:bg-brand peer-checked:text-brand-fg peer-focus-visible:ring-4 ring-brand">{d}</span>
        </label>
      ))}
    </div>
  );
}

/* ---------------- Toolbar: add weekly classes / one-off / closure / copy day ---------------- */
export function ScheduleToolbar({ programs, coaches, isAdmin, today, startOpen = false }: { programs: Program[]; coaches: Coach[]; isAdmin: boolean; today: string; startOpen?: boolean }) {
  const [open, setOpen] = useState<null | "add" | "oneoff" | "close" | "copy">(startOpen ? (isAdmin ? "add" : "oneoff") : null);
  return (
    <>
      {isAdmin ? <Button onClick={() => setOpen("add")}><Plus size={16} />Add weekly classes</Button>
        : <Button onClick={() => setOpen("oneoff")}><CalendarPlus size={16} />One-off class</Button>}
      <MoreMenu items={[
        { label: "One-off class", icon: <CalendarPlus size={18} />, onSelect: () => setOpen("oneoff"), hidden: !isAdmin },
        { label: "Copy a day", icon: <Copy size={18} />, onSelect: () => setOpen("copy"), hidden: !isAdmin },
        { label: "Close a day", icon: <Ban size={18} />, onSelect: () => setOpen("close"), hidden: !isAdmin },
        { label: "Open kiosk", icon: <MonitorSmartphone size={18} />, href: "/kiosk" },
      ]} />
      <Dialog open={open === "add"} onClose={() => setOpen(null)} title="Add weekly classes" wide><AddWeekly programs={programs} coaches={coaches} today={today} /></Dialog>
      <Dialog open={open === "oneoff"} onClose={() => setOpen(null)} title="Add a one-off class" wide><OneOff programs={programs} coaches={coaches} today={today} /></Dialog>
      <Dialog open={open === "close"} onClose={() => setOpen(null)} title="Close the gym for a day"><Closure today={today} /></Dialog>
      <Dialog open={open === "copy"} onClose={() => setOpen(null)} title="Copy a day's classes"><CopyDay /></Dialog>
    </>
  );
}

function AddWeekly({ programs, coaches, today }: { programs: Program[]; coaches: Coach[]; today: string }) {
  const [state, action] = useActionState(addTemplates, null);
  const [times, setTimes] = useState("5, 6, 9, 12, 4:30pm, 5:30pm, 6:30pm");
  const [program, setProgram] = useState(CLASS_PROGRAMS(programs)[0]?.key ?? "crossfit");
  const parsed = parseTimes(times);
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-muted">Pick the days, type the start times, done. One class is created for every day and time, and it repeats every week.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Program">
          <Select name="program_key" value={program} onChange={(e) => setProgram(e.target.value)}>
            {CLASS_PROGRAMS(programs).map((p) => <option key={p.key} value={p.key}>{p.name}{p.coming_soon ? " (coming soon)" : ""}</option>)}
          </Select>
        </Field>
        <Field label="Class name" hint="What members see. Leave blank to use the program name."><Input name="name" placeholder={programs.find((p) => p.key === program)?.name} /></Field>
      </div>
      <Field label="Days"><DayPicker /></Field>
      <Field label="Start times" hint="Separate with commas. 1–4 without am/pm means afternoon.">
        <Input name="times" value={times} onChange={(e) => setTimes(e.target.value)} />
        <div className="mt-2 flex flex-wrap gap-1">
          {parsed.times.map((t) => <Badge key={t} tone="brand">{hhmmLabel(t)}</Badge>)}
          {parsed.bad.map((t) => <Badge key={t} tone="red">?? {t}</Badge>)}
        </div>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Length (min)"><Input name="duration_min" type="number" inputMode="numeric" defaultValue={60} min={5} /></Field>
        <Field label="Class size"><Input name="capacity" type="number" inputMode="numeric" defaultValue={16} min={1} /></Field>
        <Field label="Room"><Input name="room" placeholder="Main floor" /></Field>
      </div>
      <AgeFields />
      <Field label="Coach"><CoachPicker coaches={coaches} /></Field>
      <Field label="Starts on"><Input name="starts_on" type="date" defaultValue={today} /></Field>
      <div className="flex items-center gap-3"><SubmitButton>Add classes</SubmitButton><Result state={state} /></div>
    </form>
  );
}

function OneOff({ programs, coaches, today }: { programs: Program[]; coaches: Coach[]; today: string }) {
  const [state, action] = useActionState(addOneOff, null);
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-muted">A single class on one date, like a holiday WOD, a bootcamp free session or a special event.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Program"><Select name="program_key">{CLASS_PROGRAMS(programs).map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
        <Field label="Class name"><Input name="name" placeholder="Free Bootcamp session" /></Field>
        <Field label="Date"><Input name="date" type="date" defaultValue={today} required /></Field>
        <Field label="Start time"><Input name="time" placeholder="9am" required /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Length (min)"><Input name="duration_min" type="number" defaultValue={60} /></Field>
        <Field label="Class size"><Input name="capacity" type="number" defaultValue={16} /></Field>
        <Field label="Room"><Input name="room" /></Field>
      </div>
      <AgeFields />
      <Field label="Coach"><CoachPicker coaches={coaches} /></Field>
      <Field label="Note for members (optional)"><Input name="note" placeholder="Bring a friend!" /></Field>
      <div className="flex items-center gap-3"><SubmitButton>Add class</SubmitButton><Result state={state} /></div>
    </form>
  );
}

function Closure({ today }: { today: string }) {
  const [state, action] = useActionState(addClosure, null);
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-muted">Every class that day is cancelled. Everyone booked gets a text, push and email, and pack credits go back.</p>
      <Field label="Date"><Input name="day" type="date" defaultValue={today} required /></Field>
      <Field label="Reason (members see this)"><Input name="reason" placeholder="Christmas Day" required /></Field>
      <div className="flex items-center gap-3"><SubmitButton variant="danger">Close and notify</SubmitButton><Result state={state} /></div>
    </form>
  );
}

function CopyDay() {
  const [from, setFrom] = useState(1);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      const to = new FormData(e.currentTarget).getAll("to").map(Number).filter((d) => d !== from);
      start(async () => setRes(await copyDay(from, to)));
    }}>
      <p className="text-sm text-muted">Built Monday the way you like it? Copy it to the other weekdays. Classes already there are skipped.</p>
      <Field label="Copy from"><Select value={from} onChange={(e) => setFrom(Number(e.target.value))}>{DAY_SHORT.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</Select></Field>
      <Field label="To"><DayPicker name="to" defaults={[2, 3, 4, 5]} /></Field>
      <div className="flex items-center gap-3"><Button disabled={pending}>Copy classes</Button><Result state={res} /></div>
    </form>
  );
}

export function RemoveClosure({ day }: { day: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return <button disabled={pending} onClick={() => start(async () => { await removeClosure(day); router.refresh(); })} className="mt-1 underline text-xs">Reopen</button>;
}

/* ---------------- Weekly class row ---------------- */
type T = { id: string; name: string; program_key: string; start_time: string; start_label: string; duration_min: number; capacity: number; room: string | null; coach_ids: string[]; min_age?: number | null; max_age?: number | null };

/** Optional ages for youth classes. Booking checks the athlete's age on the class date. */
function AgeFields({ min, max }: { min?: number | null; max?: number | null }) {
  const [lo, setLo] = useState(min != null ? String(min) : "");
  const [hi, setHi] = useState(max != null ? String(max) : "");
  return (
    <Field label="Ages (optional)" hint="Only for youth classes. Leave empty for all ages.">
      <div className="flex flex-wrap items-center gap-2">
        <Input name="min_age" value={lo} onChange={(e) => setLo(e.target.value)} inputMode="numeric" className="w-20" aria-label="Youngest age" placeholder="from" />
        <span className="text-muted">to</span>
        <Input name="max_age" value={hi} onChange={(e) => setHi(e.target.value)} inputMode="numeric" className="w-20" aria-label="Oldest age" placeholder="to" />
        {[[7, 11], [12, 14], [15, 18]].map(([a, b]) => (
          <button key={a} type="button" onClick={() => { setLo(String(a)); setHi(String(b)); }} className="h-9 px-3 rounded-full border border-line text-sm hover:bg-bg">{a}–{b}</button>
        ))}
        {(lo || hi) && <button type="button" onClick={() => { setLo(""); setHi(""); }} className="text-sm text-muted hover:underline">Any age</button>}
      </div>
    </Field>
  );
}
export function TemplateRow({ t, color, program, coachLabel, coaches, isAdmin }: { t: T; color: string; program: string; coachLabel: string; coaches: Coach[]; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(updateTemplate.bind(null, t.id), null);
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  return (
    <li className="px-5 py-2.5 flex items-center gap-3">
      <span className="h-8 w-1 rounded-full" style={{ background: color }} />
      <span className="w-20 tabular-nums text-sm font-semibold">{t.start_label}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">{t.name} <span className="text-muted font-normal">· {t.duration_min} min</span></span>
        <span className="block text-xs text-muted truncate">{program}{t.min_age != null || t.max_age != null ? ` · ages ${t.min_age ?? "?"}–${t.max_age ?? "+"}` : ""} · {coachLabel} · {t.capacity} spots{t.room ? ` · ${t.room}` : ""}</span>
      </span>
      {isAdmin && <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Edit"><Pencil size={14} />Edit</Button>}
      <Dialog open={open} onClose={() => setOpen(false)} title={`Edit ${t.name} · ${t.start_label}`}>
        <form action={action} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Class name"><Input name="name" defaultValue={t.name} /></Field>
            <Field label="Start time"><Input name="start_time" defaultValue={t.start_label} /></Field>
            <Field label="Length (min)"><Input name="duration_min" type="number" defaultValue={t.duration_min} /></Field>
            <Field label="Class size"><Input name="capacity" type="number" defaultValue={t.capacity} /></Field>
          </div>
          <Field label="Room"><Input name="room" defaultValue={t.room ?? ""} /></Field>
          <AgeFields min={t.min_age} max={t.max_age} />
          <Field label="Coach"><CoachPicker coaches={coaches} selected={t.coach_ids} /></Field>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <SubmitButton>Save</SubmitButton>
            <Button type="button" variant="ghost" className="text-red-700" disabled={pending}
              onClick={async () => { if (await askText("Remove this weekly class? Upcoming dates come off the schedule and anyone booked gets a message.", "Remove class", true)) start(async () => { setRes(await endTemplate(t.id)); setOpen(false); }); }}>
              <Trash2 size={14} />Remove weekly class
            </Button>
          </div>
          <Result state={state ?? res} />
        </form>
      </Dialog>
    </li>
  );
}

/* ---------------- Sub request ---------------- */
export function SubRequestRow({ id, title, who, coaches, href }: { id: string; title: string; who: string; coaches: Coach[]; href: string }) {
  const [coach, setCoach] = useState("");
  const [res, setRes] = useState<R>(null);
  const [pending, start] = useTransition();
  return (
    <li className="px-5 py-3 flex flex-wrap items-center gap-3">
      <div className="flex-1 min-w-48"><Link href={href} className="font-medium text-sm hover:underline">{title}</Link><p className="text-xs text-muted">{who}</p></div>
      <Select value={coach} onChange={(e) => setCoach(e.target.value)} className="h-9 w-44 text-sm">
        <option value="">Pick a coach…</option>
        {coaches.map((c) => <option key={c.id} value={c.id}>{c.name.replace(/ \(sample\)$/, "")}</option>)}
      </Select>
      <Button size="sm" disabled={!coach || pending} onClick={() => start(async () => setRes(await coverSub(id, coach)))}>Assign</Button>
      <Result state={res} />
    </li>
  );
}

/* ---------------- Appointment types (Recovery Room, PT, intro) ---------------- */
type Res = { id: string; kind: string; name: string; description: string | null; staff_person_id: string | null; slot_minutes: number; buffer_minutes: number; min_notice_minutes: number; max_per_day: number; hours: Record<string, string[][]> | null; is_active: boolean };
const KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export function ResourceEditor({ r, coaches, isAdmin }: { r: Res | null; coaches: Coach[]; isAdmin: boolean }) {
  const [open, setOpen] = useState(!r ? false : false);
  const [state, action] = useActionState(saveResource.bind(null, r?.id ?? null), null);
  const [gymHours, setGymHours] = useState(!r || !r.hours);
  const hrs = (k: string) => (r?.hours?.[k] ?? []).map((w) => `${hhmmLabel(w[0])}-${hhmmLabel(w[1])}`.replace(/:00/g, "").replace(/ /g, "").toLowerCase()).join(", ");
  if (!r && !open) return <Button variant="outline" className="w-full" onClick={() => setOpen(true)}><Plus size={16} />Add an appointment type</Button>;
  return (
    <Card>
      <button type="button" onClick={() => setOpen(!open)} className="w-full px-4 py-3 flex items-center gap-3 text-left">
        <span className="flex-1">
          <span className="block font-medium">{r?.name ?? "New appointment type"}</span>
          {r && <span className="block text-xs text-muted">{r.slot_minutes}-min slots{r.buffer_minutes ? ` + ${r.buffer_minutes} min reset` : ""} · {r.hours ? "custom hours" : "gym hours"}{r.is_active ? "" : " · off"}</span>}
        </span>
        {r && <Badge tone={r.kind === "recovery" ? "yellow" : r.kind === "intro" ? "blue" : "violet"}>{r.kind === "recovery" ? "Recovery" : r.kind === "intro" ? "Intro" : "PT"}</Badge>}
        <ChevronDown size={16} className={cn("text-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <form action={action} className="px-4 pb-4 space-y-3 border-t border-line pt-3">
          <fieldset disabled={!isAdmin} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type"><Select name="kind" defaultValue={r?.kind ?? "recovery"}><option value="recovery">Recovery Room</option><option value="pt">Personal training</option><option value="intro">Intro session</option></Select></Field>
              <Field label="Name"><Input name="name" defaultValue={r?.name ?? ""} placeholder="Infrared sauna" /></Field>
            </div>
            <Field label="Description (members see it)"><Textarea name="description" defaultValue={r?.description ?? ""} className="min-h-16" /></Field>
            <Field label="Coach (PT and intros)"><Select name="staff_person_id" defaultValue={r?.staff_person_id ?? ""}><option value="">None</option>{coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Slot length (min)"><Input name="slot_minutes" type="number" defaultValue={r?.slot_minutes ?? 30} /></Field>
              <Field label="Reset time after (min)" hint="Cleaning, sauna cool-down"><Input name="buffer_minutes" type="number" defaultValue={r?.buffer_minutes ?? 0} /></Field>
              <Field label="Book at least (min) ahead"><Input name="min_notice_minutes" type="number" defaultValue={r?.min_notice_minutes ?? 60} /></Field>
              <Field label="Max per person per day"><Input name="max_per_day" type="number" defaultValue={r?.max_per_day ?? 1} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="use_gym_hours" checked={gymHours} onChange={(e) => setGymHours(e.target.checked)} />Available whenever the gym is open</label>
            {!gymHours && (
              <div className="space-y-1.5">
                {KEYS.map((k, i) => (
                  <div key={k} className="flex items-center gap-2"><span className="w-10 text-sm text-muted">{DAY_SHORT[i]}</span><Input name={`hours_${k}`} defaultValue={hrs(k)} placeholder="6am-10am, 4pm-7pm" className="h-9 text-sm" /></div>
                ))}
              </div>
            )}
            <Toggle name="is_active" defaultChecked={r?.is_active ?? true} label="Members can book this" />
          </fieldset>
          {isAdmin && <div className="flex items-center gap-3"><SubmitButton>Save</SubmitButton><Result state={state} /></div>}
        </form>
      )}
    </Card>
  );
}
