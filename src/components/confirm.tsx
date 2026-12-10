"use client";
import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { buttonClass } from "./ui";
import { useBackToClose } from "@/lib/use-back-close";

/**
 * Ask before a money step or a delete. Say exactly what will happen, and name the button after the action
 * ("Remove access", not "OK"). Bottom sheet on phones, small card on bigger screens.
 *
 *   if (!(await ask({ title: "Remove access?", body: "Their profile and history stay.", confirm: "Remove access", danger: true }))) return;
 */
export type AskOptions = { title: string; body?: string; confirm: string; cancel?: string; danger?: boolean };

export function ask(opts: AskOptions): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: boolean) => {
      resolve(v);
      setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
    root.render(<AskDialog {...opts} onDone={done} />);
  });
}

function AskDialog({ title, body, confirm, cancel = "Cancel", danger, onDone }: AskOptions & { onDone: (v: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const answered = useRef(false);
  const finish = (v: boolean) => {
    if (answered.current) return;
    answered.current = true;
    ref.current?.close();
    onDone(v);
  };
  useEffect(() => { ref.current?.showModal(); }, []);
  useBackToClose(true, () => finish(false));
  return (
    <dialog
      ref={ref}
      data-testid="confirm-dialog"
      aria-labelledby="ask-title"
      onClose={() => finish(false)}
      onClick={(e) => { if (e.target === ref.current) finish(false); }}
      className="sheet-dialog m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-line bg-surface p-0 text-ink shadow-[var(--shadow-float)] max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none"
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <h2 id="ask-title" className="text-lg font-semibold">{title}</h2>
        {body && <p className="mt-1.5 text-sm text-muted">{body}</p>}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={buttonClass("secondary")} onClick={() => finish(false)}>{cancel}</button>
          <button type="button" autoFocus className={buttonClass(danger ? "danger" : "primary")} onClick={() => finish(true)}>{confirm}</button>
        </div>
      </div>
    </dialog>
  );
}

/** Same as ask(), from one sentence like "Remove this class? Anyone booked gets a message." (the question becomes the title). */
export function askText(text: string, confirm: string, danger = false) {
  const i = text.indexOf("? ");
  return ask(i > 0 ? { title: text.slice(0, i + 1), body: text.slice(i + 2), confirm, danger } : { title: text, confirm, danger });
}
