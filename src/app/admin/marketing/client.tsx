"use client";
import { useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { toggleAutomation } from "./actions";

export function NewButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{label}</Button>;
}

/** On/off switch for an automation. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className="h-11 min-w-11 grid place-items-center shrink-0 disabled:opacity-50">
      <span className={cn("relative inline-block h-7 w-12 rounded-full transition", on ? "bg-emerald-500" : "bg-zinc-300")}>
        <span className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}

export function AutomationToggle({ id, enabled, name }: { id: string; enabled: boolean; name: string }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <span className={cn("text-xs font-medium w-6 text-right", on ? "text-emerald-700" : "text-muted")}>{on ? "On" : "Off"}</span>
      <Switch on={on} disabled={pending} label={`${name}: ${on ? "on" : "off"}`} onChange={(v) => start(async () => {
        setOn(v);
        const r = await toggleAutomation(id, v);
        if (r.error) setOn(!v);
        router.refresh();
      })} />
    </div>
  );
}
