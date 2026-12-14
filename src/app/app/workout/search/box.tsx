"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { startNav } from "@/components/tap-feedback";

/** Search box for past workouts: submits on Enter (phone keyboards show "Search"). */
export function WorkoutSearchBox({ initial }: { initial: string }) {
  const [v, setV] = useState(initial);
  const router = useRouter();
  const go = (q: string) => { startNav(); router.push(q.trim() ? `/app/workout/search?q=${encodeURIComponent(q.trim())}` : "/app/workout/search"); };
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); go(v); }} className="relative">
      <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" enterKeyHint="search" value={v} onChange={(e) => setV(e.target.value)} autoFocus={!initial} data-testid="workout-search"
        placeholder="A movement, like deadlift" aria-label="Search past workouts"
        className="h-12 w-full rounded-2xl border border-line bg-surface pl-10 pr-11 text-base outline-none focus:border-brand" />
      {v && <button type="button" onClick={() => { setV(""); go(""); }} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center text-muted"><X size={18} /></button>}
    </form>
  );
}
