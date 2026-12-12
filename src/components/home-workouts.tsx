"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Dumbbell } from "lucide-react";
import { cn } from "@/lib/utils";

import { WOD_PROGRAM_COOKIE } from "@/lib/app-tabs";
export type HomeWod = { key: string; name: string; title: string | null; benchmark: string | null; parts: { label: string; body: string }[] };

/** Today's workout on Home. When the gym posts more than one (Strength & Conditioning at 8, CrossFit at 9:30…),
 *  chips switch between them right away, and the app remembers the pick for next time (and the Workout tab uses it too). */
export function HomeWorkouts({ wods, initial }: { wods: HomeWod[]; initial: string | null }) {
  const [key, setKey] = useState(initial ?? wods[0]?.key ?? null);
  const wod = wods.find((w) => w.key === key) ?? wods[0];
  const pick = (k: string) => {
    setKey(k);
    document.cookie = `${WOD_PROGRAM_COOKIE}=${encodeURIComponent(k)}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <div className="rounded-xl border border-line bg-surface" data-tour="workout">
      {wods.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto px-3 pt-3 [scrollbar-width:none]" role="tablist" aria-label="Class type" data-testid="home-wod-programs">
          {wods.map((w) => (
            <button key={w.key} type="button" role="tab" aria-selected={w.key === wod?.key} onClick={() => pick(w.key)} data-wod-program={w.key}
              className={cn("h-9 shrink-0 rounded-full border px-3 text-sm font-medium", w.key === wod?.key ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted")}>
              {w.name}
            </button>
          ))}
        </div>
      )}
      <Link href={wod ? `/app/workout?program=${wod.key}` : "/app/workout"} className="block p-3" data-testid="home-workout">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-ink text-white"><Dumbbell size={20} aria-hidden /></div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold">Today&apos;s workout{wod?.benchmark ? ` · ${wod.benchmark}` : ""}</p>
            <p className="text-sm text-muted truncate">{wod ? (wod.title || (wods.length > 1 ? wod.name : "Tap to log your score")) : "Not posted yet. Log scores and see your PRs here."}</p>
          </div>
          <ChevronRight className="text-muted" aria-hidden />
        </div>
        {wod && wod.parts.length > 0 && (
          <div className="mt-2.5 space-y-2 border-t border-line pt-2.5">
            {wod.parts.map((x, i) => (
              <div key={i} className="text-sm">
                <p className="text-xs font-semibold text-brand-strong">{x.label}</p>
                <p className="whitespace-pre-line line-clamp-3">{x.body}</p>
              </div>
            ))}
            <p className="text-sm font-medium text-brand-strong">Log my score</p>
          </div>
        )}
      </Link>
    </div>
  );
}
