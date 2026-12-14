"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight, Dumbbell, Trophy, Loader2 } from "lucide-react";
import { Sheet } from "@/components/sheet";
import { BoardList, type Board } from "@/components/workouts/board-list";
import { loadBoard } from "@/lib/board-actions";
import type { LevelNames } from "@/lib/workouts";
import { cn } from "@/lib/utils";

import { WOD_PROGRAM_COOKIE } from "@/lib/app-tabs";
export type HomeWod = { id: string; boards: { section: number; label: string; levels: boolean }[]; key: string; name: string; title: string | null; benchmark: string | null; parts: { label: string; body: string }[] };

/** Today's workout on Home. When the gym posts more than one (Strength & Conditioning at 8, CrossFit at 9:30…),
 *  chips switch between them right away, and the app remembers the pick for next time (and the Workout tab uses it too). */
export function HomeWorkouts({ wods, initial, names }: { wods: HomeWod[]; initial: string | null; names?: LevelNames }) {
  const [board, setBoard] = useState<{ section: number; rows: Board | null } | null>(null);
  const [loading, start] = useTransition();
  const [key, setKey] = useState(initial ?? wods[0]?.key ?? null);
  const wod = wods.find((w) => w.key === key) ?? wods[0];
  const openBoard = (section: number) => {
    if (!wod) return;
    setBoard({ section, rows: null });
    start(async () => { const rows = await loadBoard(wod.id, section); setBoard((b) => (b && b.section === section ? { section, rows } : b)); });
  };
  const part = wod?.boards.find((b) => b.section === board?.section);
  const pick = (k: string) => {
    setKey(k); setBoard(null);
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
      {wod && wod.boards.length > 0 && (
        <button type="button" onClick={() => openBoard(wod.boards[wod.boards.length - 1].section)} data-testid="home-board-open"
          className="flex min-h-11 w-full items-center gap-2 border-t border-line px-3 text-sm font-medium text-brand-strong">
          <Trophy size={16} aria-hidden />Leaderboard<ChevronRight size={16} className="ml-auto text-muted" aria-hidden />
        </button>
      )}
      <Sheet open={!!board} onClose={() => setBoard(null)} title={`Leaderboard${wods.length > 1 && wod ? ` · ${wod.name}` : ""}`}>
        <div data-testid="home-board">
          {wod && wod.boards.length > 1 && (
            <div className="mb-3 flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Part">
              {wod.boards.map((b) => (
                <button key={b.section} type="button" role="tab" aria-selected={b.section === board?.section} onClick={() => openBoard(b.section)} data-board-part={b.section}
                  className={cn("h-9 shrink-0 rounded-full border px-3 text-sm font-medium", b.section === board?.section ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted")}>
                  {b.label}
                </button>
              ))}
            </div>
          )}
          {!board?.rows ? <p className="flex items-center gap-2 py-6 text-sm text-muted"><Loader2 size={16} className={cn(loading && "animate-spin")} />Loading scores…</p>
            : <BoardList rows={board.rows} social names={names} levels={part?.levels ?? true} />}
          <Link href={`/app/workout?program=${wod?.key ?? ""}`} className="mt-4 flex min-h-11 items-center justify-center rounded-xl border border-line text-sm font-medium" data-testid="home-board-log">Log my score</Link>
        </div>
      </Sheet>
    </div>
  );
}
