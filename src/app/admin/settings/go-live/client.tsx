"use client";
import { copyText } from "@/lib/copy";
import { askText } from "@/components/confirm";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2 } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { Result, SubmitButton } from "@/components/form-bits";
import { cn } from "@/lib/utils";
import type { R } from "./actions";
import { saveKiloTotals, saveSwitchDate } from "./actions";

/** Runs a (bound) server action, shows its answer, and follows a returned url (Stripe pages). */
export function Run({ action, label, busyLabel, variant = "outline", size, confirmText, testId, className }: {
  action: () => Promise<R>; label: string; busyLabel?: string; variant?: "primary" | "outline" | "danger" | "secondary";
  size?: "sm" | "md" | "lg"; confirmText?: string; testId?: string; className?: string;
}) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const router = useRouter();
  return (
    <div className={cn("space-y-1.5", className)}>
      <Button type="button" variant={variant} size={size} disabled={pending} data-testid={testId}
        onClick={async () => {
          if (confirmText && !(await askText(confirmText, label, variant === "danger"))) return;
          start(async () => {
            const r = await action();
            if (r?.url) { if (r.url.startsWith("http")) { window.location.href = r.url; return; } router.push(r.url); }
            setState(r); router.refresh();
          });
        }}>
        {pending && <Loader2 size={16} className="animate-spin" />}{pending && busyLabel ? busyLabel : label}
      </Button>
      <Result state={state} />
    </div>
  );
}

/** The owner's tick for items the app can't check itself. */
export function Tick({ action, on, label = "Done", disabled }: { action: () => Promise<R>; on: boolean; label?: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <label className={cn("inline-flex items-center gap-2 text-sm font-medium select-none min-h-11", disabled ? "opacity-60" : "cursor-pointer")}>
      <input type="checkbox" className="size-5 accent-[var(--brand)]" checked={on} disabled={pending || disabled}
        onChange={() => start(async () => { await action(); router.refresh(); })} />
      {pending ? <Loader2 size={14} className="animate-spin" /> : null}{label}
    </label>
  );
}

export function SwitchDateForm({ current, min, locked }: { current: string | null; min: string; locked: boolean }) {
  const [state, action] = useActionState(saveSwitchDate, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Switch date" hint="Kilo bills everything due before this day. This app bills everything from this day on.">
        <Input type="date" name="switch_date" defaultValue={current ?? ""} min={min} disabled={locked} required data-testid="switch-date" />
      </Field>
      {!locked && <SubmitButton>Save switch date</SubmitButton>}
      <div className="basis-full"><Result state={state} /></div>
    </form>
  );
}

export function KiloTotalsForm({ current }: { current: number | null }) {
  const [state, action] = useActionState(saveKiloTotals, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Active members Kilo shows" hint="From Kilo's dashboard, on the day of the final import. Optional, a second check.">
        <Input type="number" name="active" min={0} defaultValue={current ?? ""} className="w-40" data-testid="kilo-active" />
      </Field>
      <SubmitButton variant="outline">Save</SubmitButton>
      <div className="basis-full"><Result state={state} /></div>
    </form>
  );
}

/** A block of ready-to-use text with a copy button. */
export function CopyText({ title, text, testId }: { title: string; text: string; testId?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="rounded-lg bg-subtle">
      <div className="flex items-center justify-between gap-2 px-3 h-11 border-b border-line">
        <span className="text-sm font-semibold">{title}</span>
        <Button type="button" size="sm" variant="outline" data-testid={testId}
          onClick={async () => { await copyText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
          {done ? <Check size={14} /> : <Copy size={14} />}{done ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="whitespace-pre-wrap text-sm p-3 font-sans text-ink/90">{text}</pre>
    </div>
  );
}
