"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "./ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type State = { error?: string; ok?: string } | null;
const FormState = createContext<State | undefined>(undefined);

/** "Save rules" -> "Saving…", "Send invite" -> "Sending…": the word a button shows while it works. */
export function busyWord(label: unknown): string {
  const first = typeof label === "string" ? label.trim().split(/\s+/)[0].toLowerCase() : "";
  const words: Record<string, string> = {
    save: "Saving…", send: "Sending…", add: "Adding…", create: "Creating…", book: "Booking…", charge: "Charging…", update: "Updating…",
    post: "Posting…", delete: "Deleting…", remove: "Removing…", publish: "Publishing…", import: "Importing…", read: "Reading…", make: "Making…",
    connect: "Connecting…", check: "Checking…", sign: "Signing…", pay: "Paying…", continue: "One moment…", start: "Starting…", join: "Joining…",
  };
  return words[first] ?? "Working…";
}
/** "Save rules" -> "Saved", "Send invite" -> "Sent": the word a button shows for a moment when it worked. */
export function doneWord(label: unknown): string {
  const first = typeof label === "string" ? label.trim().split(/\s+/)[0].toLowerCase() : "";
  const words: Record<string, string> = {
    save: "Saved", send: "Sent", add: "Added", create: "Created", book: "Booked", charge: "Charged", update: "Updated", post: "Posted",
    delete: "Deleted", remove: "Removed", publish: "Published", import: "Imported", connect: "Connected", sign: "Signed", pay: "Paid", join: "Joined",
  };
  return words[first] ?? "Done";
}

/**
 * A form's submit button. While the form is sending it shows a spinner and "Saving…" and can't be pressed twice;
 * inside <FormActions state={state}> it shows "Saved" with a tick for a moment when it worked.
 */
export function SubmitButton({ children, className, variant, busyLabel, doneLabel }: { children: React.ReactNode; className?: string; variant?: "primary" | "danger" | "outline" | "secondary"; busyLabel?: string; doneLabel?: string }) {
  const { pending } = useFormStatus();
  const state = useContext(FormState);
  const [done, setDone] = useState(false);
  const was = useRef(false);
  useEffect(() => {
    const finished = was.current && !pending && !!state?.ok && !state?.error;
    was.current = pending;
    if (!finished) return;
    const a = window.setTimeout(() => setDone(true), 0);
    const b = window.setTimeout(() => setDone(false), 1500);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, [pending, state]);
  return (
    <Button className={className} variant={variant} busy={pending ? (busyLabel ?? busyWord(children)) : undefined} done={done ? (doneLabel ?? doneWord(children)) : undefined}>
      {children}
    </Button>
  );
}

/**
 * The bottom of a form: its main button (and any others) with the result next to it.
 * On phones it sticks to the bottom of the screen, within thumb reach, while the form is on screen.
 */
export function FormActions({ state, children, className, sticky = true }: { state?: State; children: React.ReactNode; className?: string; sticky?: boolean }) {
  return (
    <FormState.Provider value={state ?? null}>
      <div data-actionbar={sticky ? "" : undefined}
        className={cn("flex flex-wrap items-center gap-3", sticky && "max-sm:sticky max-sm:z-10 max-sm:bottom-[var(--bottom-bar)] max-sm:-mx-4 max-sm:px-4 max-sm:py-3 max-sm:bg-surface/95 max-sm:backdrop-blur max-sm:border-t max-sm:border-line max-sm:[&>button]:flex-1", className)}>
        {children}
        {state && <Result state={state} />}
      </div>
    </FormState.Provider>
  );
}

export function Result({ state }: { state: State }) {
  if (!state) return null;
  return state.error ? <p className="text-sm text-red-600" role="alert">{state.error}</p> : <p className="text-sm text-emerald-700 inline-flex items-center gap-1" role="status"><Check size={16} />{state.ok}</p>;
}
