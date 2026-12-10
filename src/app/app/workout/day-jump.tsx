"use client";
import { useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";

/** "Pick a date" button: opens the phone's date picker and jumps straight to that day. */
export function DayJump({ day, max, href }: { day: string; max?: string; href: string }) {
  const router = useRouter();
  return (
    <label className="relative grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-surface cursor-pointer" title="Pick a date">
      <CalendarDays size={18} aria-hidden />
      <span className="sr-only">Pick a date</span>
      <input type="date" value={day} max={max} data-testid="workout-date"
        onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) router.push(href.replace("__DAY__", v)); }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  );
}
