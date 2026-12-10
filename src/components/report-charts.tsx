"use client";
import { useState } from "react";
import { fmtCell, type Fmt } from "@/lib/reports";

/** Single-series bar chart. Hover, tap or arrow keys show each bar's value. */
export function BarChart({ rows, x, y, fmt, xFmt = "text" }: { rows: Record<string, unknown>[]; x: string; y: string; fmt: Fmt; xFmt?: Fmt }) {
  const [active, setActive] = useState<number | null>(null);
  const data = rows.slice(0, 40).map((r) => ({ label: fmtCell(r[x], xFmt), v: Number(r[y] ?? 0) }));
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => d.v), 0) || 1;
  const shown = active ?? null;
  return (
    <div className="px-5 pb-4">
      <div className="h-5 text-xs text-muted" aria-live="polite">
        {shown != null ? <><span>{data[shown].label}</span> · <span className="font-medium text-ink">{fmtCell(data[shown].v, fmt)}</span></> : "Hover a bar to see its value"}
      </div>
      <div
        className="mt-1 flex items-end gap-[2px] h-40 border-b border-line outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
        role="img" aria-label={data.map((d) => `${d.label}: ${fmtCell(d.v, fmt)}`).join(", ")} tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); setActive((a) => Math.max(0, (a ?? data.length) - 1)); }
          if (e.key === "ArrowRight") { e.preventDefault(); setActive((a) => Math.min(data.length - 1, (a ?? -1) + 1)); }
        }}
        onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}
      >
        {data.map((d, i) => (
          <div key={i} className="flex-1 h-full flex items-end cursor-default" onPointerEnter={() => setActive(i)} onClick={() => setActive(i)}>
            <div
              className={`w-full max-w-10 mx-auto rounded-t-[4px] transition-colors ${active === i ? "bg-brand-strong" : "bg-brand"}`}
              style={{ height: `${Math.max(d.v > 0 ? 2 : 0, (d.v / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted mt-1">
        <span>{data[0].label}</span>
        {data.length > 1 && <span>{data[data.length - 1].label}</span>}
      </div>
    </div>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;

/** Visits by weekday and hour. One hue, light to dark. */
export function HeatMap({ cells }: { cells: { dow: number; hour: number; n: number }[] }) {
  const [active, setActive] = useState<{ dow: number; hour: number; n: number } | null>(null);
  if (!cells.length) return <p className="px-5 pb-4 text-sm text-muted">No check-ins in this range.</p>;
  const hours = cells.map((c) => c.hour);
  const lo = Math.min(...hours), hi = Math.max(...hours);
  const max = Math.max(...cells.map((c) => c.n), 1);
  const get = (d: number, h: number) => cells.find((c) => c.dow === d && c.hour === h)?.n ?? 0;
  const cols = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  return (
    <div className="px-5 pb-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Visits by day and hour">
      <div className="h-5 text-xs text-muted" aria-live="polite">
        {active ? <>{DAYS[active.dow - 1]} {hourLabel(active.hour)} · <span className="font-medium text-ink">{active.n} visit{active.n === 1 ? "" : "s"}</span></> : "Darker = busier. Hover a square for the count."}
      </div>
      <table className="mt-1 border-separate border-spacing-[2px] text-xs" onPointerLeave={() => setActive(null)}>
        <thead><tr><th />{cols.map((h) => <th key={h} className="font-normal text-muted w-7">{hourLabel(h)}</th>)}</tr></thead>
        <tbody>
          {DAYS.map((d, di) => (
            <tr key={d}>
              <th className="pr-2 font-normal text-muted text-left">{d}</th>
              {cols.map((h) => {
                const n = get(di + 1, h);
                return (
                  <td key={h} className="p-0">
                    <button
                      type="button" aria-label={`${d} ${hourLabel(h)}: ${n} visits`}
                      onPointerEnter={() => setActive({ dow: di + 1, hour: h, n })} onFocus={() => setActive({ dow: di + 1, hour: h, n })}
                      className="block h-7 w-7 rounded-[4px] border border-line/60 outline-none focus-visible:ring-2 focus-visible:ring-ink"
                      style={{ background: n ? `color-mix(in oklab, var(--brand) ${Math.round(12 + (n / max) * 88)}%, white)` : "transparent" }}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lead funnel: each step's bar is its share of the first step. */
export function Funnel({ steps }: { steps: { label: string; n: number }[] }) {
  const top = Number(steps[0]?.n ?? 0) || 1;
  return (
    <ol className="px-5 pb-5 space-y-2">
      {steps.map((s, i) => {
        const n = Number(s.n ?? 0);
        const pct = Math.round((n / top) * 100);
        const prev = i > 0 ? Number(steps[i - 1].n ?? 0) : null;
        return (
          <li key={s.label} title={`${s.label}: ${n}`}>
            <div className="flex justify-between text-sm"><span>{s.label}</span><span className="tabular-nums font-medium">{n.toLocaleString()}<span className="text-muted font-normal"> · {pct}%{prev ? ` (${Math.round((n / prev) * 100)}% of the step before)` : ""}</span></span></div>
            <div className="mt-1 h-2.5 rounded-full bg-zinc-100 overflow-hidden"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
          </li>
        );
      })}
    </ol>
  );
}
