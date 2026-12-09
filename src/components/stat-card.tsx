"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type SparkPoint = { label: string; value: number; display: string };

/**
 * Dashboard stat tile. The whole card opens the list behind the number (href),
 * and the optional 12-point trend line shows each point's value on hover / tap / arrow keys.
 */
export function StatCard({
  label, value, hint, tone, href, spark, sparkLabel, cta, children, className,
}: {
  children?: React.ReactNode; className?: string;
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "up" | "down";
  href?: string; spark?: SparkPoint[]; sparkLabel?: string; cta?: string;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
        {href && <ArrowUpRight size={16} className="text-muted opacity-0 -translate-x-1 translate-y-1 transition group-hover:opacity-100 group-hover:translate-x-0 group-hover:translate-y-0 group-focus-visible:opacity-100" aria-hidden />}
      </div>
      <p className="mt-1.5 text-3xl font-semibold tracking-tight">{value}</p>
      {children}
      {hint && <p className={cn("mt-1 text-xs", tone === "down" ? "text-red-600" : tone === "up" ? "text-emerald-700" : "text-muted")}>{hint}</p>}
      {href && cta && <p className="mt-2 text-xs font-medium text-brand-strong">{cta}</p>}
    </>
  );
  return (
    <div className={cn("group relative rounded-2xl border border-line bg-surface shadow-sm transition hover:shadow-md hover:-translate-y-0.5 hover:border-zinc-300 focus-within:ring-2 focus-within:ring-brand", className)}>
      {href ? (
        <Link href={href} className="block p-4 pb-3 rounded-2xl outline-none" aria-label={`${label}: open details`}>{body}</Link>
      ) : (
        <div className="p-4 pb-3">{body}</div>
      )}
      {spark && spark.length > 1 && <Sparkline points={spark} label={sparkLabel ?? label} />}
    </div>
  );
}

function Sparkline({ points, label }: { points: SparkPoint[]; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  const W = 240, H = 44, PAD = 4;
  const max = Math.max(...points.map((p) => p.value), 1);
  const min = Math.min(...points.map((p) => p.value), 0);
  const x = (i: number) => PAD + (i * (W - 2 * PAD)) / (points.length - 1);
  const y = (v: number) => H - PAD - ((v - min) / (max - min || 1)) * (H - 2 * PAD);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const last = points.length - 1;
  const shown = active ?? last;
  return (
    <div className="relative px-4 pb-3">
      <div className="flex items-center justify-between text-[11px] text-muted h-4" aria-live="polite">
        <span>{points[shown].label}</span>
        <span className="font-medium text-ink">{points[shown].display}</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-11 mt-1 touch-none outline-none rounded focus-visible:ring-2 focus-visible:ring-brand"
        role="img" aria-label={`${label} trend. ${points.map((p) => `${p.label}: ${p.display}`).join(", ")}`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); setActive((a) => Math.max(0, (a ?? last) - 1)); }
          if (e.key === "ArrowRight") { e.preventDefault(); setActive((a) => Math.min(last, (a ?? last) + 1)); }
        }}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const rel = ((e.clientX - r.left) / r.width) * W;
          setActive(Math.max(0, Math.min(last, Math.round(((rel - PAD) / (W - 2 * PAD)) * last))));
        }}
      >
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${d} L${x(last)},${H} L${x(0)},${H} Z`} fill={`url(#g${id})`} />
        <path d={d} fill="none" stroke="var(--brand)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {active != null && <line x1={x(active)} x2={x(active)} y1={0} y2={H} stroke="var(--muted)" strokeWidth={1} vectorEffect="non-scaling-stroke" strokeDasharray="2 2" />}
      </svg>
      {/* Marker drawn in HTML so it stays round when the SVG stretches. */}
      <span
        className="pointer-events-none absolute h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-surface -translate-x-1/2 -translate-y-1/2"
        style={{ left: `calc(1rem + (100% - 2rem) * ${x(shown) / W})`, top: `calc(1.25rem + 0.25rem + 2.75rem * ${y(points[shown].value) / H})` }}
      />
    </div>
  );
}
