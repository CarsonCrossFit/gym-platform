"use client";
import { useState } from "react";

type Cell = { day: string; n: number };
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** Classes per day for the last weeks: one hue, darker = more classes. Hover or tap a day to read it. */
export function WorkoutCalendar({ grid }: { grid: Cell[][] }) {
  const [hover, setHover] = useState<Cell | null>(null);
  const fill = (n: number) => (n <= 0 ? "var(--line)" : n === 1 ? "color-mix(in oklab, var(--brand) 55%, var(--surface))" : "var(--brand)");
  const months = grid.map((w, i) => { const m = w[0].day.slice(5, 7); return i === 0 || grid[i - 1][0].day.slice(5, 7) !== m ? new Date(`${w[0].day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) : ""; });
  return (
    <div data-testid="workout-calendar">
      <div className="overflow-x-auto">
        <div className="inline-grid gap-[3px]" style={{ gridTemplateColumns: `16px repeat(${grid.length}, 16px)` }}>
          <span />
          {months.map((m, i) => <span key={i} className="text-[11px] text-muted leading-3 whitespace-nowrap">{m}</span>)}
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <div key={d} className="contents">
              <span className="text-xs text-muted leading-4">{d % 2 === 0 ? "MTWTFSS"[d] : ""}</span>
              {grid.map((w, i) => {
                const c = w[d];
                if (c.n < 0) return <span key={i} />;
                return (
                  <button key={i} type="button" aria-label={`${fmt(c.day)}: ${c.n ? `${c.n} class${c.n > 1 ? "es" : ""}` : "no class"}`}
                    onMouseEnter={() => setHover(c)} onFocus={() => setHover(c)} onClick={() => setHover(c)} onMouseLeave={() => setHover(null)}
                    className="touch-exempt h-4 w-4 rounded-[4px] outline-offset-1" style={{ background: fill(c.n) }} data-cal={c.day} data-n={c.n} />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3 text-xs text-muted">
        <span className="min-h-4 flex-1">{hover ? <><span className="text-ink font-medium">{fmt(hover.day)}</span>: {hover.n ? `${hover.n} class${hover.n > 1 ? "es" : ""}` : "no class"}</> : "Hover or tap a day"}</span>
        <span className="inline-flex items-center gap-1">None <i className="h-3 w-3 rounded-[3px] inline-block" style={{ background: fill(0) }} /><i className="h-3 w-3 rounded-[3px] inline-block" style={{ background: fill(1) }} /> 1 <i className="h-3 w-3 rounded-[3px] inline-block" style={{ background: fill(2) }} /> 2+</span>
      </div>
    </div>
  );
}
