"use client";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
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
      className={`m-auto w-[calc(100%-2rem)] ${wide ? "max-w-2xl" : "max-w-md"} rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl`}
    >
      <div className="flex items-center justify-between px-5 pt-4 pb-2">
        <h2 className="font-semibold text-lg">{title}</h2>
        <button onClick={onClose} className="p-2 -mr-2 text-muted hover:text-ink" aria-label="Close"><X size={18} /></button>
      </div>
      <div className="px-5 pb-5">{children}</div>
    </dialog>
  );
}

export function CopyField({ value }: { value: string }) {
  return (
    <div className="flex gap-2">
      <input readOnly value={value} className="flex-1 h-10 rounded-xl border border-line bg-bg px-3 text-xs" onFocus={(e) => e.target.select()} />
      <button type="button" className="h-10 rounded-xl bg-ink text-white px-3 text-sm font-semibold" onClick={(e) => { navigator.clipboard?.writeText(value); (e.target as HTMLButtonElement).textContent = "Copied"; }}>Copy</button>
    </div>
  );
}
