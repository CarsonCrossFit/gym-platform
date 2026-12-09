"use client";
import { useActionState, useState, useTransition, useRef, useEffect } from "react";
import { Card, Button, Textarea, Input } from "@/components/ui";
import { addActivity, toggleTask } from "../actions";
import { fmtDate, fmtDateTime, cn } from "@/lib/utils";
import { StickyNote, ListTodo, PhoneCall, Check, Loader2 } from "lucide-react";

type Activity = { id: string; kind: string; body: string; due_at: string | null; done_at: string | null; created_at: string; created_by: string | null };

export function NotesPanel({ personId, activities }: { personId: string; activities: Activity[]; me: string }) {
  const [kind, setKind] = useState<"note" | "task" | "call">("note");
  const [state, action, pending] = useActionState(addActivity.bind(null, personId), null);
  const formRef = useRef<HTMLFormElement>(null);
  const [, start] = useTransition();
  useEffect(() => { if (state?.ok) formRef.current?.reset(); }, [state]);

  const tasks = activities.filter((a) => a.kind === "task" && !a.done_at);
  const rest = activities.filter((a) => !(a.kind === "task" && !a.done_at));
  const kinds = [
    { k: "note" as const, l: "Note", i: <StickyNote size={15} /> },
    { k: "task" as const, l: "Task", i: <ListTodo size={15} /> },
    { k: "call" as const, l: "Log a call", i: <PhoneCall size={15} /> },
  ];

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 space-y-5">
        <Card className="p-4">
          <form ref={formRef} action={action} className="space-y-3">
            <input type="hidden" name="kind" value={kind} />
            <div className="flex gap-1">
              {kinds.map((x) => (
                <button type="button" key={x.k} onClick={() => setKind(x.k)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 h-9 text-sm font-medium", kind === x.k ? "bg-ink text-white" : "text-muted hover:bg-bg")}>{x.i}{x.l}</button>
              ))}
            </div>
            <Textarea name="body" rows={3} placeholder={kind === "task" ? "What needs to happen? e.g. Call about the Olympic lifting program" : kind === "call" ? "How did the call go?" : "Coaches and staff can see notes. Members never do."} />
            <div className="flex flex-wrap items-center gap-3">
              {kind === "task" && <label className="text-sm text-muted inline-flex items-center gap-2">Due <Input type="date" name="due_at" className="h-9 w-auto" /></label>}
              <Button disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Save {kind === "call" ? "call" : kind}</Button>
              {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
            </div>
          </form>
        </Card>
        <Card>
          <ul className="divide-y divide-line">
            {rest.length === 0 && <li className="px-5 py-6 text-sm text-muted">Nothing here yet.</li>}
            {rest.map((a) => (
              <li key={a.id} className="px-5 py-3">
                <p className={cn("text-sm", a.kind === "task" && "line-through text-muted")}>{a.body}</p>
                <p className="text-xs text-muted mt-0.5 capitalize">{a.kind === "system" ? "System" : a.kind}{a.done_at ? " · done" : ""} · {fmtDateTime(a.created_at)}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card className="h-fit">
        <div className="px-5 pt-4 pb-2 font-semibold">Open tasks</div>
        {tasks.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No open tasks.</p> : (
          <ul className="px-3 pb-3">
            {tasks.map((t) => {
              const overdue = t.due_at && new Date(t.due_at) < new Date(new Date().toDateString());
              return (
                <li key={t.id} className="flex items-start gap-3 rounded-xl px-2 py-2 hover:bg-bg">
                  <button onClick={() => start(() => toggleTask(t.id, personId, true))} className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-zinc-300 hover:border-emerald-500 hover:bg-emerald-50" aria-label="Mark done"><Check size={13} className="opacity-0 hover:opacity-100 text-emerald-600" /></button>
                  <div>
                    <p className="text-sm">{t.body}</p>
                    <p className={cn("text-xs", overdue ? "text-red-600" : "text-muted")}>{overdue ? "Overdue · " : "Due "}{fmtDate(t.due_at)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
