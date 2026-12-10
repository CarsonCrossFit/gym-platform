"use client";
import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Check, CircleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A short message at the bottom of the screen after something is saved. Goes away by itself after 5 seconds.
 * Pass `undo` to show an Undo button (only where undoing is safe and simple).
 *
 *   toast("Saved");
 *   toast("Class removed", { undo: () => restore(id) });
 *   toast("Couldn't save. Try again.", { tone: "error" });
 */
type Toast = { id: number; text: string; tone: "ok" | "error"; undo?: () => void };
let root: Root | null = null;
let items: Toast[] = [];
let push: ((t: Toast[]) => void) | null = null;
let n = 0;

export function toast(text: string, opts: { tone?: "ok" | "error"; undo?: () => void } = {}) {
  if (typeof document === "undefined") return;
  if (!root) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    root.render(<Toaster />);
  }
  const t: Toast = { id: ++n, text, tone: opts.tone ?? "ok", undo: opts.undo };
  items = [...items.slice(-2), t];
  push?.(items);
  setTimeout(() => dismiss(t.id), t.undo ? 6000 : 5000);
}
function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  push?.(items);
}

function Toaster() {
  const [list, setList] = useState<Toast[]>(() => items);
  useEffect(() => { push = setList; return () => { push = null; }; }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4 bottom-[calc(var(--bottom-bar)+var(--action-bar)+0.75rem)] sm:bottom-6">
      {list.map((t) => (
        <div key={t.id} role="status" data-testid="toast"
          className={cn("pop pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-lg px-4 py-3 text-sm text-white shadow-[var(--shadow-float)]", t.tone === "error" ? "bg-red-700" : "bg-ink")}>
          {t.tone === "error" ? <CircleAlert size={18} aria-hidden /> : <Check size={18} aria-hidden />}
          <span className="flex-1">{t.text}</span>
          {t.undo && (
            <button type="button" className="min-h-11 sm:min-h-0 rounded-md px-2 font-medium underline underline-offset-2" onClick={() => { t.undo?.(); dismiss(t.id); }}>Undo</button>
          )}
          <button type="button" aria-label="Close" className="grid h-11 w-11 sm:h-8 sm:w-8 place-items-center -mr-2 opacity-80 hover:opacity-100" onClick={() => dismiss(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}
