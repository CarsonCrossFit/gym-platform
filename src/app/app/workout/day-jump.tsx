"use client";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { startNav } from "@/components/tap-feedback";

/** The day's name doubles as the date picker: tap it and the phone's calendar opens. */
export function DayJump({ day, max, href, label, sub }: { day: string; max?: string; href: string; label: string; sub?: string }) {
  const router = useRouter();
  return (
    <label className="relative inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg pr-2 cursor-pointer hover:bg-black/5" title="Pick a date">
      <h1 className="text-2xl font-black tracking-tight truncate">{label}</h1>
      {sub && <span className="text-sm text-muted whitespace-nowrap">{sub}</span>}
      <ChevronDown size={18} className="shrink-0 text-muted" aria-hidden />
      <input type="date" value={day} max={max} data-testid="workout-date" aria-label="Pick a date"
        onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { startNav(); router.push(href.replace("__DAY__", v)); } }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  );
}
