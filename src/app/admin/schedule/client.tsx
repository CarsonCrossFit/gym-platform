"use client";
import { MoreMenu } from "@/components/more-menu";
import { askText } from "@/components/confirm";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { Dialog } from "@/components/dialog";
import { Button, Input, Select, Field, Badge } from "@/components/ui";
import { SubmitButton, Result, FormActions } from "@/components/form-bits";
import { parseTimes, hhmmLabel, DAY_SHORT } from "@/lib/time";
import { classTypes } from "@/lib/event-types";
import { addTemplates, updateTemplate, endTemplate, addOneOff, addClosure, removeClosure, coverSub, copyDay } from "./actions";
import { Plus, CalendarPlus, Ban, Copy, Pencil, Trash2, MonitorSmartphone } from "lucide-react";

type R = { error?: string; ok?: string } | null;
type Coach = { id: string; name: string; first: string };
type Program = { key: string; name: string; coming_soon?: boolean };

const CLASS_PROGRAMS = (ps: Program[]) => classTypes(ps);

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
        { label: "Class kiosk (coaches)", icon: <MonitorSmartphone size={18} />, href: "/class-kiosk" },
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
      <FormActions state={state}><SubmitButton>Add classes</SubmitButton></FormActions>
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
      <FormActions state={state}><SubmitButton>Add class</SubmitButton></FormActions>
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
      <FormActions state={state}><SubmitButton variant="danger">Close and notify</SubmitButton></FormActions>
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

