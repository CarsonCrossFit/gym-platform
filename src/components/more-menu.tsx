"use client";
import Link from "@/components/link";
import { useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useBackToClose, leaveOnLinkClick } from "@/lib/use-back-close";

/**
 * The "⋯" menu next to a page's one primary button. Holds the other, less-used actions.
 * Items are links (href) or buttons (onSelect). Use danger for deletes.
 */
export type MoreItem = { label: string; icon?: React.ReactNode; href?: string; onSelect?: () => void; danger?: boolean; testId?: string; hidden?: boolean };

export function MoreMenu({ items, label = "More actions", align = "right" }: { items: MoreItem[]; label?: string; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useBackToClose(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  const cls = (i: MoreItem) => cn("flex w-full items-center gap-3 rounded-md px-3 min-h-11 sm:min-h-9 text-left text-sm hover:bg-subtle [&_svg]:text-muted", i.danger && "text-red-700 [&_svg]:text-red-600");
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} data-testid="more-menu"
        className="grid h-11 w-11 sm:h-10 sm:w-10 place-items-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-subtle">
        <MoreHorizontal size={20} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label} onClickCapture={leaveOnLinkClick(router)} className={cn("pop absolute top-full z-40 mt-2 w-60 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-float)]", align === "right" ? "right-0" : "left-0")}>
          {shown.map((i) => i.href ? (
            <Link key={i.label} href={i.href} role="menuitem" data-testid={i.testId} className={cls(i)} onClick={() => setOpen(false)}>{i.icon}{i.label}</Link>
          ) : (
            <button key={i.label} type="button" role="menuitem" data-testid={i.testId} className={cls(i)} onClick={() => { setOpen(false); i.onSelect?.(); }}>{i.icon}{i.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
