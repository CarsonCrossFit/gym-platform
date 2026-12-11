"use client";
import { useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/copy";
import { X } from "lucide-react";
import { useBackToClose } from "@/lib/use-back-close";

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useBackToClose(open, onClose);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={`sheet-dialog m-auto w-[calc(100%-2rem)] ${wide ? "max-w-2xl" : "max-w-md"} max-h-[90dvh] rounded-xl border border-line bg-surface p-0 text-ink shadow-[var(--shadow-float)] max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none`}
    >
      <div className="flex items-center justify-between px-5 pt-4 pb-2">
        <h2 className="font-semibold text-lg">{title}</h2>
        <button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center -mr-3 rounded-lg text-muted hover:text-ink hover:bg-black/5" aria-label="Close"><X size={20} /></button>
      </div>
      <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  );
}

export function CopyField({ value }: { value: string }) {
  const box = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"" | "done" | "failed">("");
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input ref={box} readOnly aria-label="Link to copy" value={value} className="min-w-0 flex-1 h-11 sm:h-10 rounded-lg border border-line-strong bg-subtle px-3 text-sm" onFocus={(e) => e.target.select()} />
        <button type="button" data-testid="copy-field" className="h-11 sm:h-10 rounded-lg border border-line-strong bg-surface hover:bg-subtle px-3 text-sm font-medium"
          onClick={async () => {
            const ok = await copyText(value);
            setState(ok ? "done" : "failed");
            if (!ok) { box.current?.focus(); box.current?.select(); }
            else setTimeout(() => setState(""), 2000);
          }}>{state === "done" ? "Copied" : "Copy"}</button>
      </div>
      {state === "failed" && <p className="text-sm text-muted">Your phone blocked copying. The link is selected: press and hold it, then tap Copy.</p>}
    </div>
  );
}
