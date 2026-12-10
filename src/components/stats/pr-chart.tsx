"use client";
import { useMemo, useState } from "react";
import { liftLabel } from "@/lib/workouts";

type Log = { lift: string; reps: number; weight_lb: number; on_date: string; is_pr: boolean };
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" });

/**
 * Weight over time for one lift and rep scheme. One series, so no legend; PRs are the filled dots.
 * Hover (or tap) a dot to read it; the list under the chart is the table view.
 */
export function PrChart({ logs }: { logs: Log[] }) {
  const combos = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of logs) m.set(`${l.lift}:${l.reps}`, (m.get(`${l.lift}:${l.reps}`) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [logs]);
  const [pick, setPick] = useState(combos[0] ?? "");
  const [hover, setHover] = useState<number | null>(null);
  if (!combos.length) return <p className="text-sm text-muted">Log a lift twice and your progress chart shows up here.</p>;
  const [lift, repsS] = (combos.includes(pick) ? pick : combos[0]).split(":");
  const reps = Number(repsS);
  const pts = logs.filter((l) => l.lift === lift && l.reps === reps).sort((a, b) => a.on_date.localeCompare(b.on_date));
  const W = 340, H = 180, L = 40, R = 12, T = 12, B = 26;
  const t = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
  const x0 = t(pts[0].on_date), x1 = Math.max(t(pts[pts.length - 1].on_date), x0 + 86400000 * 7);
  const ws = pts.map((p) => Number(p.weight_lb));
  const lo = Math.floor((Math.min(...ws) * 0.9) / 10) * 10, hi = Math.ceil((Math.max(...ws) * 1.05) / 10) * 10 || 10;
  const sx = (d: string) => L + ((t(d) - x0) / (x1 - x0)) * (W - L - R);
  const sy = (w: number) => T + (1 - (w - lo) / (hi - lo || 1)) * (H - T - B);
  const ticks = Array.from({ length: 4 }, (_, i) => Math.round(lo + ((hi - lo) * i) / 3));
  const name = `${liftLabel(lift)} ${reps === 1 ? "1RM" : `${reps}RM`}`;
  const hp = hover !== null ? pts[hover] : null;
  return (
    <div data-testid="pr-chart">
      <div className="flex items-center gap-2 mb-2">
        <select value={`${lift}:${reps}`} onChange={(e) => { setPick(e.target.value); setHover(null); }} aria-label="Lift and reps" className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
          {combos.map((k) => { const [l, r] = k.split(":"); return <option key={k} value={k}>{liftLabel(l)} {r === "1" ? "1RM" : `${r}RM`}</option>; })}
        </select>
        <span className="text-xs text-muted">{pts.length} logged</span>
      </div>
      <p className="text-sm font-semibold">{name}, weight (lb) by date</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[520px] h-auto select-none" role="img" aria-label={`${name} over time`} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} stroke="var(--line)" strokeWidth={1} />
            <text x={L - 6} y={sy(v) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">{v}</text>
          </g>
        ))}
        <text x={L} y={H - 8} fontSize={10} fill="var(--muted)">{fmt(pts[0].on_date)}</text>
        {pts.length > 1 && <text x={W - R} y={H - 8} textAnchor="end" fontSize={10} fill="var(--muted)">{fmt(pts[pts.length - 1].on_date)}</text>}
        {pts.length > 1 && <polyline fill="none" stroke="var(--brand)" strokeWidth={2} strokeLinejoin="round" points={pts.map((p) => `${sx(p.on_date)},${sy(Number(p.weight_lb))}`).join(" ")} />}
        {hp && <line x1={sx(hp.on_date)} x2={sx(hp.on_date)} y1={T} y2={H - B} stroke="var(--muted)" strokeDasharray="3 3" strokeWidth={1} />}
        {pts.map((p, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
            <circle cx={sx(p.on_date)} cy={sy(Number(p.weight_lb))} r={12} fill="transparent" />
            <circle cx={sx(p.on_date)} cy={sy(Number(p.weight_lb))} r={p.is_pr ? 5 : 4} fill={p.is_pr ? "var(--brand)" : "var(--surface)"} stroke={p.is_pr ? "var(--surface)" : "var(--brand)"} strokeWidth={2} />
          </g>
        ))}
      </svg>
      <p className="text-xs text-muted min-h-4" data-testid="pr-chart-readout">
        {hp ? <><span className="text-ink font-medium">{fmt(hp.on_date)}</span>: {+Number(hp.weight_lb).toFixed(1)} lb{hp.is_pr ? " · PR" : ""}</> : "Filled dots are PRs. Hover or tap a dot."}
      </p>
    </div>
  );
}
