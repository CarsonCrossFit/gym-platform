"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Select, Textarea } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { setGymPlan, setGymStatus, extendTrial, setGymFlag, saveGymNote, openSupport, deleteGymForGood, resetOwnerTwoStep, setDomainStatus } from "@/lib/platform-actions";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { STATUS_LABEL } from "@/lib/plan";

type R = { ok?: string; error?: string; url?: string } | null;

function useRun() {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const router = useRouter();
  const run = (fn: () => Promise<R>) => start(async () => { const r = await fn(); setState(r); router.refresh(); });
  return { pending, state, run };
}

export function PlanStatus({ gym, plan, interval, status, plans }: { gym: string; plan: string; interval: "month" | "year"; status: string; plans: { key: string; name: string }[] }) {
  const [p, setP] = useState(plan);
  const [iv, setIv] = useState(interval);
  const [st, setSt] = useState(status);
  const a = useRun();
  const b = useRun();
  return (
    <div className="grid sm:grid-cols-2 gap-5">
      <div className="space-y-2">
        <p className="text-sm font-medium">Plan</p>
        <div className="flex gap-2">
          <Select value={p} onChange={(e) => setP(e.target.value)} aria-label="Plan">{plans.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select>
          <Select value={iv} onChange={(e) => setIv(e.target.value as "month" | "year")} aria-label="Billing">{[["month", "Monthly"], ["year", "Yearly"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={a.pending || (p === plan && iv === interval)} onClick={() => a.run(() => setGymPlan(gym, p, iv))} data-testid="save-plan">{a.pending && <Loader2 size={14} className="animate-spin" />}Save plan</Button>
        <Result state={a.state} />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Account status</p>
        <Select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Account status">{Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={b.pending || st === status} onClick={() => b.run(() => setGymStatus(gym, st))} data-testid="save-status">Save status</Button>
          {status !== "comped" && <>
            <Button type="button" size="sm" variant="secondary" disabled={b.pending} onClick={() => b.run(() => extendTrial(gym, 7))} data-testid="extend-7">Trial +7 days</Button>
            <Button type="button" size="sm" variant="secondary" disabled={b.pending} onClick={() => b.run(() => extendTrial(gym, 14))}>+14 days</Button>
          </>}
        </div>
        <Result state={b.state} />
      </div>
    </div>
  );
}

export function FlagRow({ gym, feature, label, inPlan, flag }: { gym: string; feature: string; label: string; inPlan: boolean; flag: boolean | undefined }) {
  const r = useRun();
  const value = flag === undefined ? "plan" : flag ? "on" : "off";
  const effective = flag === undefined ? inPlan : flag;
  return (
    <li className="flex items-center gap-3 px-5 py-2.5" data-flag={feature} data-effective={effective ? "1" : "0"}>
      <span className="flex-1 min-w-0 text-sm">{label}</span>
      <span className={effective ? "text-xs font-semibold text-emerald-700" : "text-xs text-muted"}>{effective ? "On" : "Off"}</span>
      <Select className="h-9 w-40 text-sm" value={value} disabled={r.pending} aria-label={`${label} switch`} onChange={(e) => r.run(() => setGymFlag(gym, feature, e.target.value as "on" | "off" | "plan"))}>
        <option value="plan">As plan ({inPlan ? "on" : "off"})</option>
        <option value="on">Always on</option>
        <option value="off">Always off</option>
      </Select>
      {r.state?.error && <span className="text-xs text-red-600">{r.state.error}</span>}
    </li>
  );
}

export function NoteBox({ gym, note }: { gym: string; note: string }) {
  const [v, setV] = useState(note);
  const r = useRun();
  return (
    <div className="space-y-2">
      <Textarea rows={3} value={v} onChange={(e) => setV(e.target.value)} maxLength={2000} placeholder="Private note about this gym (only the platform team sees it)" aria-label="Note" />
      <Button type="button" size="sm" variant="outline" disabled={r.pending || v === note} onClick={() => r.run(() => saveGymNote(gym, v))}>Save note</Button>
      <Result state={r.state} />
    </div>
  );
}

export function SupportButton({ gym, open, own }: { gym: string; open: boolean; own: boolean }) {
  const r = useRun();
  return (
    <div className="space-y-1.5">
      <Button type="button" variant={open || own ? "primary" : "outline"} disabled={r.pending || (!open && !own)} onClick={() => r.run(() => openSupport(gym))} data-testid="open-support">
        {r.pending && <Loader2 size={14} className="animate-spin" />}{own ? "Open this gym" : "Open support view (look-only)"}
      </Button>
      {!open && !own && <p className="text-xs text-muted">The owner has to allow it first, in their Settings &gt; Plan &amp; billing.</p>}
      <Result state={r.state} />
    </div>
  );
}

export function DeleteGym({ gym, name }: { gym: string; name: string }) {
  const { pending, state, run } = useRun();
  const [typed, setTyped] = useState("");
  return (
    <div className="space-y-2" data-testid="console-delete">
      <p className="text-sm text-muted">Removes the gym, its members, logins that belong only to it, and all its history. This can&apos;t be undone. Suggest the owner downloads their data first (Settings &gt; Your data).</p>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`Type "${name}" to confirm`} aria-label="Gym name to confirm"
        className="w-full h-10 rounded-lg border border-line bg-surface px-3 text-sm" data-testid="console-delete-name" />
      <Button type="button" variant="danger" disabled={pending || typed.trim().toLowerCase() !== name.trim().toLowerCase()} data-testid="console-delete-go"
        onClick={() => run(() => deleteGymForGood(gym, typed))}>
        {pending && <Loader2 size={14} className="animate-spin" />}Delete this gym for good
      </Button>
      <Result state={state} />
    </div>
  );
}

/** Lost phone: clear a customer owner's two-step sign-in, after checking it's really them. */
export function OwnerTwoStepReset({ gym, userId, email }: { gym: string; userId: string; email: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={async () => {
      if (!(await ask({ title: `Reset two-step sign-in for ${email}?`, body: "Only after you've confirmed it's really them (call the gym's phone number on file). It's logged.", confirm: "Reset", danger: true }))) return;
      start(async () => { const r = await resetOwnerTwoStep(gym, userId); toast(r?.error ?? r?.ok ?? "", { tone: r?.error ? "error" : "ok" }); router.refresh(); });
    }}>Reset</Button>
  );
}

export function DomainMark({ gym, id, active }: { gym: string; id: string; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => start(async () => { const r = await setDomainStatus(gym, id, active ? "pending" : "active"); toast(r?.error ?? r?.ok ?? "", { tone: r?.error ? "error" : "ok" }); router.refresh(); })}>
      {active ? "Mark waiting" : "Mark connected"}
    </Button>
  );
}
