"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * On a phone, My tasks shows one group at a time with a row of chips (with counts) to switch,
 * so the page stays about one screen long. On a tablet or computer every group shows.
 */
// one column; side by side on big screens so the page uses the whole window
const SECS = "space-y-6 2xl:grid 2xl:grid-cols-2 2xl:items-start 2xl:gap-6 2xl:space-y-0";

export function TaskSections({ tabs, children }: { tabs: { key: string; label: string; count: number }[]; children: React.ReactNode }) {
  const [pick, setPick] = useState(tabs[0]?.key ?? "");
  if (tabs.length < 2) return <div className={SECS}>{children}</div>;
  return (
    <>
      <div role="tablist" aria-label="Task groups" data-testid="task-tabs"
        className="sm:hidden -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={pick === t.key} onClick={() => setPick(t.key)}
            className={cn("shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3.5 min-h-11 text-sm font-medium whitespace-nowrap",
              pick === t.key ? "border-ink bg-ink text-white" : "border-line-strong bg-surface text-ink")}>
            {t.label}<span className={cn("tabular-nums", pick === t.key ? "text-white/80" : "text-muted")}>{t.count}</span>
          </button>
        ))}
      </div>
      <style>{`@media (max-width: 639px) { [data-task-secs] > [data-sec]:not([data-sec="${pick.replace(/[^a-z]/g, "")}"]) { display: none; } }`}</style>
      <div className={SECS} data-task-secs>{children}</div>
    </>
  );
}
