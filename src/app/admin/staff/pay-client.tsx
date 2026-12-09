"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Toggle, buttonClass } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { WORK_TYPES, UNITS, FREQUENCIES, PAYROLL_FORMATS } from "@/lib/payroll";
import { approvePeriod, reopenPeriod, markExported, reviewTime, addHours, deleteEntry, clock, savePaySettings, saveProfile, addCert, deleteCert, addRate, deleteRate, type R } from "./pay-actions";
import { Check, X, Download, Trash2, LogIn, LogOut, Loader2 } from "lucide-react";

/* ---------- Hours waiting for approval ---------- */
export type PendingRow = { id: string; who: string; when: string; what: string; length: string; note: string | null };
export function HoursReview({ rows }: { rows: PendingRow[] }) {
  const [picked, setPicked] = useState<string[]>(rows.map((r) => r.id));
  const [state, setState] = useState<R>(null);
  const [pending, start] = useTransition();
  const all = picked.length === rows.length;
  const run = (approve: boolean) => start(async () => { setState(await reviewTime(picked, approve)); setPicked([]); });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-line">
        <label className="inline-flex items-center gap-2 text-sm mr-auto min-h-10">
          <input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={all} onChange={() => setPicked(all ? [] : rows.map((r) => r.id))} />
          {picked.length} of {rows.length} picked
        </label>
        <Button size="sm" variant="outline" disabled={!picked.length || pending} onClick={() => run(false)}><X size={16} />Reject</Button>
        <Button size="sm" disabled={!picked.length || pending} onClick={() => run(true)}>{pending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Approve {picked.length || ""}</Button>
      </div>
      {state && <div className="px-5 pt-3"><Result state={state} /></div>}
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id}>
            <label className="flex items-start gap-3 px-5 py-3 cursor-pointer hover:bg-bg">
              <input type="checkbox" className="h-5 w-5 mt-0.5 accent-[var(--brand)]" checked={picked.includes(r.id)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} aria-label={`Pick ${r.who} ${r.when}`} />
              <span className="flex-1 min-w-0">
                <span className="font-medium">{r.who}</span> <span className="text-muted">· {r.what}</span>
                <span className="block text-sm text-muted">{r.when} · {r.length}{r.note ? ` · “${r.note}”` : ""}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Add hours (staff: own, waits for approval; admin: anyone) ---------- */
export function AddHoursForm({ people, today }: { people?: { id: string; name: string }[]; today: string }) {
  const [state, action] = useActionState(addHours, null);
  const [mode, setMode] = useState<"times" | "hours">("times");
  return (
    <form action={action} className="space-y-3 px-5 pb-5">
      {people && (
        <Field label="Who"><Select name="person_id" required defaultValue="">{[<option key="" value="" disabled>Pick a person</option>, ...people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)]}</Select></Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Day"><Input type="date" name="work_date" defaultValue={today} max={today} required /></Field>
        <Field label="Work">
          <Select name="work_type" defaultValue="admin">{WORK_TYPES.filter((w) => w.key !== "class").map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}</Select>
        </Field>
      </div>
      <div className="flex gap-1 text-sm" role="radiogroup" aria-label="How to enter the time">
        {(["times", "hours"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
            className={`h-9 px-3 rounded-lg border ${mode === m ? "bg-ink text-white border-ink" : "border-line"}`}>{m === "times" ? "Start and end" : "Number of hours"}</button>
        ))}
      </div>
      {mode === "times" ? (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Start"><Input type="time" name="start" required /></Field>
          <Field label="End"><Input type="time" name="end" required /></Field>
        </div>
      ) : (
        <Field label="Hours"><Input type="number" name="hours" step="0.25" min="0.25" max="24" inputMode="decimal" required /></Field>
      )}
      <Field label="What it was for (optional)"><Input name="note" placeholder="e.g. Programming next week" /></Field>
      <SubmitButton className="w-full">{people ? "Add hours" : "Send for approval"}</SubmitButton>
      <Result state={state} />
    </form>
  );
}

export function RemoveEntry({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button type="button" disabled={pending} onClick={() => start(async () => { const r = await deleteEntry(id); if (r?.error) setErr(r.error); })}
        className="grid h-10 w-10 place-items-center rounded-xl text-muted hover:text-red-600 hover:bg-red-50" aria-label="Remove this entry"><Trash2 size={16} /></button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </>
  );
}

/* ---------- Clock in / out ---------- */
export function ClockButton({ clockedIn, since }: { clockedIn: boolean; since?: string }) {
  const [state, setState] = useState<R>(null);
  const [pending, start] = useTransition();
  const [type, setType] = useState("admin");
  return (
    <div className="space-y-2">
      {!clockedIn && (
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="What you're working on">
          {WORK_TYPES.filter((w) => w.key !== "class").map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
        </Select>
      )}
      <Button className="w-full h-14 text-base" variant={clockedIn ? "danger" : "primary"} disabled={pending}
        onClick={() => start(async () => setState(await clock(!clockedIn, type)))}>
        {pending ? <Loader2 size={18} className="animate-spin" /> : clockedIn ? <LogOut size={18} /> : <LogIn size={18} />}
        {clockedIn ? `Clock out${since ? ` (in since ${since})` : ""}` : "Clock in"}
      </Button>
      <Result state={state} />
    </div>
  );
}

/* ---------- Payroll actions ---------- */
export function PayrollActions({ day, status, canApprove, canExport, blockers }: { day: string; status: string; canApprove: boolean; canExport: boolean; blockers: string | null }) {
  const [state, setState] = useState<R>(null);
  const [pending, start] = useTransition();
  const [format, setFormat] = useState("simple");
  const router = useRouter();
  const go = (fn: (d: string) => Promise<R>) => start(async () => { setState(await fn(day)); router.refresh(); });
  return (
    <div className="space-y-3">
      {canApprove && status === "open" && (
        <div>
          <Button disabled={pending || !!blockers} onClick={() => go(approvePeriod)} className="w-full">{pending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Approve this pay period</Button>
          {blockers && <p className="text-xs text-muted mt-1.5">{blockers}</p>}
        </div>
      )}
      {canExport && (
        <div className="space-y-2">
          <Field label="Payroll file for">
            <Select value={format} onChange={(e) => setFormat(e.target.value)}>{PAYROLL_FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</Select>
          </Field>
          <a href={`/admin/staff/payroll/export?day=${day}&format=${format}`} className={buttonClass(status === "open" ? "outline" : "primary", "md", "w-full")}><Download size={16} />Download CSV</a>
          {status === "open" && <p className="text-xs text-muted">Approve first so the numbers can&apos;t change after you send them.</p>}
        </div>
      )}
      {canApprove && status === "approved" && <Button variant="outline" className="w-full" disabled={pending} onClick={() => go(markExported)}>Mark as sent to payroll</Button>}
      {canApprove && status !== "open" && (
        <button type="button" disabled={pending} onClick={() => { if (confirm("Reopen this pay period? Hours can be changed again and you'll need to approve it again.")) go(reopenPeriod); }}
          className="text-sm text-muted hover:text-ink underline underline-offset-2">Reopen to make changes</button>
      )}
      <Result state={state} />
    </div>
  );
}

/* ---------- Pay settings ---------- */
export function PaySettingsForm({ rules, isOwner }: { rules: Record<string, unknown>; isOwner: boolean }) {
  const [state, action] = useActionState(savePaySettings, null);
  const v = (k: string, d = "") => String(rules[k] ?? "") || d;
  return (
    <form action={action} className="space-y-5 px-5 pb-5">
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="How often you pay staff"><Select name="pay_frequency" defaultValue={v("pay_frequency", "biweekly")}>{FREQUENCIES.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</Select></Field>
        <Field label="A day a pay period starts on" hint="Weekly and every-two-weeks periods count from this day."><Input type="date" name="pay_period_anchor" defaultValue={v("pay_period_anchor", "2026-01-05")} /></Field>
      </div>
      {isOwner ? <Toggle name="manager_sees_pay" defaultChecked={rules.manager_sees_pay === true} label="Managers can see staff pay" hint="Off: managers approve hours but don't see rates or pay amounts." />
        : <p className="text-sm text-muted">Only the owner can change whether managers see staff pay.</p>}
      <fieldset className="space-y-2">
        <legend className="font-semibold text-sm">Xero account codes (for the daily summary)</legend>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Field label="Sales"><Input name="xero_sales_code" defaultValue={v("xero_sales_code", "4100")} /></Field>
          <Field label="Refunds"><Input name="xero_refunds_code" defaultValue={v("xero_refunds_code", "4300")} /></Field>
          <Field label="Stripe fees"><Input name="xero_fees_code" defaultValue={v("xero_fees_code", "6040")} /></Field>
          <Field label="Stripe clearing" hint="Best: a 'Stripe clearing' account"><Input name="xero_clearing_code" defaultValue={v("xero_clearing_code", "1310")} /></Field>
          <Field label="Cash & checks"><Input name="xero_cash_code" defaultValue={v("xero_cash_code", "1310")} /></Field>
          <Field label="Tax rate name"><Input name="xero_tax_rate" defaultValue={v("xero_tax_rate", "Tax Exempt")} /></Field>
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="font-semibold text-sm">ADP (only if you use ADP)</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Company code"><Input name="adp_company_code" defaultValue={v("adp_company_code")} /></Field>
          <Field label="Earnings code for per-class pay" hint="Ask ADP which code they set up"><Input name="adp_earnings_code" defaultValue={v("adp_earnings_code")} /></Field>
        </div>
      </fieldset>
      <div className="flex items-center gap-3"><SubmitButton>Save</SubmitButton><Result state={state} /></div>
    </form>
  );
}

/* ---------- Staff profile ---------- */
const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
export function ProfileForm({ personId, p }: { personId: string; p: { title: string | null; employment: string; payroll_id: string | null; is_active: boolean; availability: Record<string, string> } }) {
  const [state, action] = useActionState(saveProfile.bind(null, personId), null);
  return (
    <form action={action} className="space-y-4 px-5 pb-5">
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Title"><Input name="title" defaultValue={p.title ?? ""} placeholder="e.g. Head coach" /></Field>
        <Field label="Paid as"><Select name="employment" defaultValue={p.employment}><option value="w2">Employee (W-2)</option><option value="1099">Contractor (1099)</option></Select></Field>
        <Field label="Payroll ID" hint="Employee # in Gusto, ADP or QuickBooks"><Input name="payroll_id" defaultValue={p.payroll_id ?? ""} /></Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium mb-1.5">Usually available</legend>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {DAYS.map(([k, l]) => <Field key={k} label={l}><Input name={`av_${k}`} defaultValue={p.availability?.[k] ?? ""} placeholder="5-9am" /></Field>)}
        </div>
      </fieldset>
      <Toggle name="is_active" defaultChecked={p.is_active} label="On the team" hint="Off: no flat pay and hidden from the team list. History stays." />
      <div className="flex items-center gap-3"><SubmitButton>Save profile</SubmitButton><Result state={state} /></div>
    </form>
  );
}

export function CertForm({ personId }: { personId: string }) {
  const [state, action] = useActionState(addCert.bind(null, personId), null);
  return (
    <form action={action} className="grid sm:grid-cols-[2fr_1fr_1fr_auto] gap-2 items-end px-5 pb-5">
      <Field label="Certification"><Input name="name" placeholder="CPR / First aid" required /></Field>
      <Field label="Issued"><Input type="date" name="issued_on" /></Field>
      <Field label="Expires"><Input type="date" name="expires_on" /></Field>
      <SubmitButton>Add</SubmitButton>
      <div className="sm:col-span-4"><Result state={state} /></div>
    </form>
  );
}

export function RemoveButton({ kind, id, personId, label }: { kind: "cert" | "rate"; id: string; personId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} aria-label={label}
      onClick={() => { if (confirm(`${label}?`)) start(async () => { await (kind === "cert" ? deleteCert(id, personId) : deleteRate(id, personId)); }); }}
      className="grid h-10 w-10 place-items-center rounded-xl text-muted hover:text-red-600 hover:bg-red-50">{pending ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}</button>
  );
}

export function RateForm({ personId, today }: { personId: string; today: string }) {
  const [state, action] = useActionState(addRate.bind(null, personId), null);
  const [type, setType] = useState("class");
  const unitFor: Record<string, string> = { class: "per_class", pt: "per_session", intro: "per_session", admin: "per_hour", management: "per_period", sales: "per_sale", other: "per_hour" };
  const [unit, setUnit] = useState("per_class");
  return (
    <form action={action} className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1.2fr_1fr_auto] gap-2 items-end px-5 pb-5">
      <Field label="Work"><Select name="work_type" value={type} onChange={(e) => { setType(e.target.value); setUnit(unitFor[e.target.value]); }}>{WORK_TYPES.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}</Select></Field>
      <Field label="Rate ($)"><Input name="rate" inputMode="decimal" placeholder="25" required /></Field>
      <Field label="Paid"><Select name="unit" value={unit} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</Select></Field>
      <Field label="Starting"><Input type="date" name="effective_from" defaultValue={today} /></Field>
      <SubmitButton>Save</SubmitButton>
      <div className="col-span-2 sm:col-span-5"><Result state={state} /></div>
    </form>
  );
}
