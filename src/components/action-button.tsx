"use client";
import { useRef, useState } from "react";
import { Button } from "./ui";
import { busyWord, doneWord } from "./form-bits";
import { toast } from "./toast";
import { cn } from "@/lib/utils";

type Out = { error?: string } | void | null | undefined | unknown;

/**
 * A button for one action that talks to the server: tap once and it shows "Booking…", then "Booked" with a tick.
 * A second tap while it works does nothing, so nobody is booked or charged twice.
 * With `disabledReason` it looks faded and a tap explains why ("Sign your waiver to book").
 */
export function ActionButton({ onAction, children, busyLabel, doneLabel, disabledReason, className, variant, size, ...rest }:
  Omit<React.ComponentProps<typeof Button>, "onClick" | "busy" | "done"> & { onAction: () => Promise<Out> | Out; busyLabel?: string; doneLabel?: string | null; disabledReason?: string | null }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const lock = useRef(false);
  const click = async () => {
    if (disabledReason) { toast(disabledReason, { tone: "error" }); return; }
    if (lock.current) return;
    lock.current = true;
    setState("busy");
    try {
      const r = await onAction();
      const err = r && typeof r === "object" && "error" in r ? (r as { error?: string }).error : undefined;
      if (err) { toast(err, { tone: "error" }); setState("idle"); }
      else if (doneLabel === null) setState("idle");
      else { setState("done"); window.setTimeout(() => setState("idle"), 1500); }
    } catch {
      toast("That didn't go through. Check your connection and try again.", { tone: "error" });
      setState("idle");
    } finally {
      lock.current = false;
    }
  };
  return (
    <Button {...rest} variant={variant} size={size} onClick={click} aria-disabled={disabledReason ? true : undefined} data-why={disabledReason ?? undefined}
      className={cn(disabledReason && "opacity-50", className)}
      busy={state === "busy" ? (busyLabel ?? busyWord(children)) : undefined}
      done={state === "done" ? (doneLabel ?? doneWord(children)) : undefined}>
      {children}
    </Button>
  );
}
