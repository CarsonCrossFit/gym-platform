"use client";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { CardHeader } from "@/components/ui";

/**
 * A section that folds to one tappable row on a phone, so long pages stay short.
 * On a tablet or computer it is always open and the fold button is hidden.
 * Folded content stays in the page (just hidden on phones), so links and forms inside keep working.
 */
export function PhoneFold({ title, summary, defaultOpen = false, className, children, id, header, subtitle, action }:
  { title: React.ReactNode; summary?: React.ReactNode; defaultOpen?: boolean; className?: string; children: React.ReactNode; id?: string;
    /** also show a normal card header on tablets and computers */ header?: boolean; subtitle?: React.ReactNode; action?: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section id={id} className={cn("rounded-xl border border-line bg-surface", className)} data-fold={open ? "open" : "closed"}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="sm:hidden flex w-full items-center gap-3 px-4 min-h-14 text-left">
        <span className="flex-1 min-w-0">
          <span className="block font-semibold">{title}</span>
          {summary && <span className="block text-sm text-muted truncate">{summary}</span>}
        </span>
        <ChevronDown size={18} aria-hidden className={cn("shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      <div className={cn(!open && "max-sm:hidden", open && "max-sm:border-t max-sm:border-line")}>
        {header && <div className="max-sm:hidden"><CardHeader title={title} subtitle={subtitle} action={action} /></div>}
        {header && subtitle && <p className="sm:hidden px-4 pt-3 text-sm text-muted">{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}
