"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus, Moon, Sun, Settings2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Opts = { programs: { key: string; name: string }[]; program: string; day: string; today: string; parts: { i: number; label: string; shown: boolean }[]; zoom: number; dark: boolean; clock: boolean; board: boolean; ann: boolean; cols: string };

const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** The TV's settings bar. Hides itself after a few seconds; move the mouse or press a key to bring it back. Settings live in the link, so bookmark it. */
export function TvControls(o: Opts) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setVisible(true); clearTimeout(t); t = setTimeout(() => setVisible(false), 5000); };
    wake();
    window.addEventListener("mousemove", wake); window.addEventListener("keydown", wake); window.addEventListener("touchstart", wake);
    return () => { clearTimeout(t); window.removeEventListener("mousemove", wake); window.removeEventListener("keydown", wake); window.removeEventListener("touchstart", wake); };
  }, []);
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null) q.delete(k); else q.set(k, v); }
    router.replace(`${path}?${q.toString()}`, { scroll: false });
  };
  const toggle = (key: string, on: boolean) => go({ [key]: on ? null : "0" });
  const togglePart = (i: number) => {
    const hidden = o.parts.filter((p) => (p.i === i ? p.shown : !p.shown)).map((p) => p.i);
    go({ hide: hidden.length ? hidden.join(",") : "none" });
  };
  const chip = (on: boolean) => cn("h-9 px-3 rounded-full text-sm font-medium border inline-flex items-center gap-1.5", on ? "bg-ink text-white border-ink" : "bg-surface text-ink border-line");
  const btn = "h-9 min-w-9 px-2 rounded-lg border border-line bg-surface text-ink text-sm font-medium inline-flex items-center justify-center gap-1";

  return (
    <div data-testid="tv-controls" style={{ fontSize: 16 }}
      className={cn("fixed inset-x-0 top-0 z-50 p-3 transition-opacity duration-300", visible ? "opacity-100" : "opacity-0 pointer-events-none")}>
      <div className="mx-auto max-w-[1600px] rounded-2xl border border-line bg-surface/95 backdrop-blur shadow-lg p-3 flex flex-wrap items-center gap-2 text-ink">
        <Settings2 size={18} className="text-muted" />
        <select aria-label="Program" value={o.program} onChange={(e) => go({ program: e.target.value })} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
          {o.programs.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
        <button className={btn} aria-label="Day before" onClick={() => go({ day: addDays(o.day, -1) })}><ChevronLeft size={16} /></button>
        <input type="date" aria-label="Day" value={o.day} onChange={(e) => e.target.value && go({ day: e.target.value === o.today ? null : e.target.value })} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm" />
        <button className={btn} aria-label="Next day" onClick={() => go({ day: addDays(o.day, 1) })}><ChevronRight size={16} /></button>
        {o.day !== o.today && <button className={btn} onClick={() => go({ day: null })}>Today</button>}
        <span className="mx-1 h-6 w-px bg-line" />
        {o.parts.map((p) => <button key={p.i} className={chip(p.shown)} aria-pressed={p.shown} onClick={() => togglePart(p.i)} data-tv-chip={p.i}>{p.label}</button>)}
        <span className="mx-1 h-6 w-px bg-line" />
        <button className={chip(o.board)} aria-pressed={o.board} onClick={() => toggle("lb", o.board)}>Leaderboard</button>
        <button className={chip(o.ann)} aria-pressed={o.ann} onClick={() => toggle("ann", o.ann)}>Announcements</button>
        <button className={chip(o.clock)} aria-pressed={o.clock} onClick={() => toggle("clock", o.clock)}>Clock</button>
        <span className="ml-auto inline-flex items-center gap-1">
          <select aria-label="Columns" value={o.cols} onChange={(e) => go({ cols: e.target.value === "auto" ? null : e.target.value })} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
            <option value="auto">Auto columns</option><option value="1">1 column</option><option value="2">2 columns</option><option value="3">3 columns</option><option value="4">4 columns</option>
          </select>
          <button className={btn} aria-label="Smaller text" onClick={() => go({ z: String(Math.max(50, o.zoom - 10)) })}><Minus size={16} /></button>
          <span className="w-12 text-center text-sm tabular-nums" data-testid="tv-zoom">{o.zoom}%</span>
          <button className={btn} aria-label="Bigger text" onClick={() => go({ z: String(Math.min(250, o.zoom + 10)) })}><Plus size={16} /></button>
          <button className={btn} aria-label={o.dark ? "Light mode" : "Dark mode"} onClick={() => go({ dark: o.dark ? null : "1" })}>{o.dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button className={btn} aria-label="Full screen" onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }}><Maximize size={16} /></button>
        </span>
      </div>
    </div>
  );
}

/** Big wall clock in the gym's time zone. */
export function TvClock({ tz }: { tz: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { const tick = () => setNow(new Date()); const first = setTimeout(tick, 0); const t = setInterval(tick, 1000); return () => { clearTimeout(first); clearInterval(t); }; }, []);
  if (!now) return <span className="tabular-nums">&nbsp;</span>;
  return <span className="tabular-nums" data-testid="tv-clock">{now.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })}</span>;
}
