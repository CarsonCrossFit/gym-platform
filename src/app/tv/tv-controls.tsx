"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus, Moon, Sun, Settings2, LayoutGrid } from "lucide-react";
import { cn } from "@/lib/utils";

type Opts = {
  programs: { key: string; name: string }[]; program: string; day: string; today: string;
  parts: { i: number; key: string; label: string; shown: boolean }[];
  dark: boolean; clock: boolean; board: boolean; ann: boolean; ch: boolean; hasBoard: boolean; hasAnn: boolean; hasCh: boolean;
};

const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/**
 * The TV's settings bar. Hides itself after a few seconds; move the mouse or press a key to bring it back.
 * Program, day, shown parts and dark mode live in the link (bookmark it); card positions and text sizes are saved on the TV.
 * Always dark with white text so it reads the same in light and dark mode. It takes its own space at the top
 * (rather than covering the cards) so every card's handles can be reached while arranging.
 */
export function TvControls(o: Opts) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setVisible(true); clearTimeout(t); t = setTimeout(() => setVisible(false), 5000); };
    const first = setTimeout(wake, 0);
    window.addEventListener("pointermove", wake); window.addEventListener("keydown", wake); window.addEventListener("pointerdown", wake);
    return () => { clearTimeout(first); clearTimeout(t); window.removeEventListener("pointermove", wake); window.removeEventListener("keydown", wake); window.removeEventListener("pointerdown", wake); };
  }, []);
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null) q.delete(k); else q.set(k, v); }
    router.replace(`${path}?${q.toString()}`, { scroll: false });
  };
  const toggle = (key: string, on: boolean) => go({ [key]: on ? "0" : null });
  const togglePart = (i: number) => {
    const hidden = o.parts.filter((p) => (p.i === i ? p.shown : !p.shown)).map((p) => p.i);
    go({ hide: hidden.length ? hidden.join(",") : "none" });
  };
  // The hide button on a card.
  useEffect(() => {
    const onHide = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (key === "lb") return toggle("lb", true);
      if (key === "ann") return toggle("ann", true);
      if (key === "ch") return toggle("ch", true);
      const p = o.parts.find((x) => x.key === key);
      if (p) togglePart(p.i);
    };
    window.addEventListener("tv:hide-card", onHide);
    return () => window.removeEventListener("tv:hide-card", onHide);
  });
  const chip = (on: boolean) => cn("h-9 px-3 rounded-full text-sm font-medium border inline-flex items-center gap-1.5 transition",
    on ? "bg-white text-zinc-900 border-white" : "bg-transparent text-white/75 border-white/30 hover:border-white/60 line-through decoration-white/40");
  const btn = "h-9 min-w-9 px-2 rounded-lg border border-white/25 bg-white/10 text-white text-sm font-medium inline-flex items-center justify-center gap-1 hover:bg-white/20";
  const field = "h-9 rounded-lg border border-white/25 bg-zinc-800 text-white px-2 text-sm [color-scheme:dark]";
  const scaleAll = (f: number) => window.dispatchEvent(new CustomEvent("tv:scale-all", { detail: f }));

  return (
    <div data-testid="tv-controls" style={{ fontSize: 16 }}
      className={cn("shrink-0 overflow-hidden transition-all duration-300", visible ? "max-h-60 opacity-100" : "max-h-0 opacity-0 pointer-events-none")}>
      <div className="rounded-2xl border border-white/10 bg-zinc-900/95 backdrop-blur shadow-2xl p-3 flex flex-wrap items-center gap-2 text-white">
        <Settings2 size={18} className="text-white/60" />
        <select aria-label="Program" value={o.program} onChange={(e) => go({ program: e.target.value })} className={field}>
          {o.programs.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
        <button className={btn} aria-label="Day before" onClick={() => go({ day: addDays(o.day, -1) })}><ChevronLeft size={16} /></button>
        <input type="date" aria-label="Day" value={o.day} onChange={(e) => e.target.value && go({ day: e.target.value === o.today ? null : e.target.value })} className={field} />
        <button className={btn} aria-label="Next day" onClick={() => go({ day: addDays(o.day, 1) })}><ChevronRight size={16} /></button>
        {o.day !== o.today && <button className={btn} onClick={() => go({ day: null })}>Today</button>}
        <span className="mx-1 h-6 w-px bg-white/20" />
        {o.parts.map((p) => <button key={p.i} className={chip(p.shown)} aria-pressed={p.shown} onClick={() => togglePart(p.i)} data-tv-chip={p.i}>{p.label}</button>)}
        {o.hasBoard && <button className={chip(o.board)} aria-pressed={o.board} onClick={() => toggle("lb", o.board)}>Leaderboard</button>}
        {o.hasAnn && <button className={chip(o.ann)} aria-pressed={o.ann} onClick={() => toggle("ann", o.ann)}>Announcements</button>}
        {o.hasCh && <button className={chip(o.ch)} aria-pressed={o.ch} onClick={() => toggle("ch", o.ch)}>Challenge</button>}
        <button className={chip(o.clock)} aria-pressed={o.clock} onClick={() => toggle("clock", o.clock)}>Clock</button>
        <span className="ml-auto inline-flex items-center gap-1">
          <span className="text-sm text-white/70 mr-1">All text</span>
          <button className={btn} aria-label="Smaller text" onClick={() => scaleAll(1 / 1.1)}><Minus size={16} /></button>
          <button className={btn} aria-label="Bigger text" onClick={() => scaleAll(1.1)}><Plus size={16} /></button>
          <button className={btn} onClick={() => window.dispatchEvent(new Event("tv:reset-layout"))} title="Put every card back in its starting place and size"><LayoutGrid size={16} />Reset layout</button>
          <button className={btn} aria-label={o.dark ? "Light mode" : "Dark mode"} onClick={() => go({ dark: o.dark ? null : "1" })}>{o.dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button className={btn} aria-label="Full screen" onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }}><Maximize size={16} /></button>
        </span>
        <p className="basis-full text-xs text-white/60">Drag a card by its top bar to move it, drag its bottom-right corner to resize, and use − / + on a card for its text. The layout is saved on this TV.</p>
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
