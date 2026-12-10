"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GripVertical, Minus, Plus, Maximize2, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

export type TvCard = { key: string; label: string; node: ReactNode; kind: "part" | "board" | "ann" };
type Box = { x: number; y: number; w: number; h: number; m: number; z: number }; // % of the board, text multiplier, stacking
type Layout = Record<string, Box>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 2) / 2; // snap to half a percent

/** Where cards go before anyone moves them: workout parts on the left, leaderboard and announcements on the right. */
export function defaultLayout(cards: TvCard[]): Layout {
  const parts = cards.filter((c) => c.kind === "part");
  const side = cards.filter((c) => c.kind !== "part");
  const gap = 1.2;
  const leftW = side.length ? 68 : 100;
  const out: Layout = {};
  const n = parts.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(n / cols));
  parts.forEach((c, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const lastRowCount = n - (rows - 1) * cols;
    const span = row === rows - 1 && lastRowCount < cols && i === n - 1 ? cols - col : 1; // last card fills its row
    const w = (leftW - gap * (cols - 1)) / cols;
    const h = (100 - gap * (rows - 1)) / rows;
    out[c.key] = { x: col * (w + gap), y: row * (h + gap), w: w * span + gap * (span - 1), h, m: 1, z: 1 };
  });
  const sideX = leftW + (parts.length ? gap : 0), sideW = 100 - sideX;
  side.forEach((c, i) => {
    const each = (100 - gap * (side.length - 1)) / side.length;
    const h = side.length === 2 ? (i === 0 ? 58 : 100 - 58 - gap) : each;
    const y = side.length === 2 ? (i === 0 ? 0 : 58 + gap) : i * (each + gap);
    out[c.key] = { x: sideX, y, w: sideW, h, m: 1, z: 1 };
  });
  return out;
}

/**
 * The TV board: every workout part, the leaderboard and announcements are cards you can drag, resize and
 * make bigger or smaller. Text sizes itself to fill each card (workouts change every day); A- / A+ nudge it.
 * The layout is saved on this TV for each program.
 */
export function TvBoard({ cards, storeKey, zoom }: { cards: TvCard[]; storeKey: string; zoom: number }) {
  const board = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<Layout | null>(null);
  const [editing, setEditing] = useState(true);
  const [active, setActive] = useState<string | null>(null);
  const [live, setLive] = useState<{ key: string; box: Box } | null>(null); // the card being dragged, before it's saved
  const defaults = useMemo(() => defaultLayout(cards), [cards]);

  // Load the saved layout for this program on this TV.
  useEffect(() => {
    const load = () => { try { setSaved(JSON.parse(localStorage.getItem(storeKey) || "null")); } catch { setSaved(null); } };
    const t = setTimeout(load, 0);
    const onReset = () => { localStorage.removeItem(storeKey); setSaved(null); };
    window.addEventListener("tv:reset-layout", onReset);
    return () => { clearTimeout(t); window.removeEventListener("tv:reset-layout", onReset); };
  }, [storeKey]);

  // Handles show while the mouse moves, like the settings bar.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setEditing(true); clearTimeout(t); t = setTimeout(() => { setEditing(false); setActive(null); }, 5000); };
    const first = setTimeout(wake, 0);
    window.addEventListener("pointermove", wake); window.addEventListener("keydown", wake); window.addEventListener("pointerdown", wake);
    return () => { clearTimeout(first); clearTimeout(t); window.removeEventListener("pointermove", wake); window.removeEventListener("keydown", wake); window.removeEventListener("pointerdown", wake); };
  }, []);

  const layout: Layout = useMemo(() => {
    const out: Layout = {};
    for (const c of cards) out[c.key] = saved?.[c.key] ?? defaults[c.key];
    return out;
  }, [cards, saved, defaults]);

  const commit = useCallback((next: Layout) => {
    setSaved(next);
    try { localStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* private mode: layout just isn't kept */ }
  }, [storeKey]);
  const patch = useCallback((key: string, p: Partial<Box>) => commit({ ...layout, [key]: { ...layout[key], ...p } }), [commit, layout]);

  // Global A- / A+ from the settings bar scales every card.
  useEffect(() => {
    const onScale = (e: Event) => {
      const f = (e as CustomEvent<number>).detail;
      const next: Layout = {};
      for (const [k, b] of Object.entries(layout)) next[k] = { ...b, m: clamp(+(b.m * f).toFixed(3), 0.3, 4) };
      commit(next);
    };
    window.addEventListener("tv:scale-all", onScale);
    return () => window.removeEventListener("tv:scale-all", onScale);
  }, [layout, commit]);

  const startDrag = (key: string, mode: "move" | "resize") => (e: React.PointerEvent) => {
    if (!board.current) return;
    e.preventDefault(); e.stopPropagation();
    const rect = board.current.getBoundingClientRect();
    const start = { px: e.clientX, py: e.clientY, ...layout[key] };
    const topZ = Math.max(...Object.values(layout).map((b) => b.z || 1)) + 1;
    setActive(key);
    let cur = { ...layout[key], z: topZ };
    setLive({ key, box: cur });
    const move = (ev: PointerEvent) => {
      const dx = ((ev.clientX - start.px) / rect.width) * 100, dy = ((ev.clientY - start.py) / rect.height) * 100;
      if (mode === "move") cur = { ...cur, x: round(clamp(start.x + dx, 0, 100 - start.w)), y: round(clamp(start.y + dy, 0, 100 - start.h)) };
      else cur = { ...cur, w: round(clamp(start.w + dx, 8, 100 - start.x)), h: round(clamp(start.h + dy, 8, 100 - start.y)) };
      setLive({ key, box: cur });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setLive(null);
      if (mode === "move") {
        // Dropped onto another card: swap places with it (an easy way to reorder).
        const px = ((ev.clientX - rect.left) / rect.width) * 100, py = ((ev.clientY - rect.top) / rect.height) * 100;
        const target = Object.entries(layout).find(([k, o]) => k !== key && cards.some((c) => c.key === k) && px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h);
        if (target) {
          const [tk, tb] = target;
          const mine = layout[key];
          commit({ ...layout, [key]: { ...mine, x: tb.x, y: tb.y, w: tb.w, h: tb.h, z: cur.z }, [tk]: { ...tb, x: mine.x, y: mine.y, w: mine.w, h: mine.h } });
          return;
        }
      }
      commit({ ...layout, [key]: cur });
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  return (
    <div ref={board} className="relative flex-1 min-h-0" data-testid="tv-board" data-editing={editing ? "1" : "0"}>
      {cards.map((c) => {
        const b = live?.key === c.key ? live.box : layout[c.key];
        if (!b) return null;
        return (
          <div key={c.key} data-tv-card={c.key}
            className={cn("absolute rounded-2xl border bg-surface flex flex-col overflow-hidden transition-shadow",
              editing ? "border-dashed border-muted/60" : "border-line", active === c.key && "ring-4 ring-brand/50 shadow-2xl")}
            style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, zIndex: b.z || 1 }}
            onPointerDown={() => setActive(c.key)}>
            {editing && (
              <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-1 px-2 py-1 bg-zinc-900/85 text-white text-sm" style={{ fontSize: 14 }}>
                <button className="cursor-move touch-none inline-flex items-center gap-1 px-1 py-1 rounded hover:bg-white/15 flex-1 min-w-0 text-left" onPointerDown={startDrag(c.key, "move")} aria-label={`Move ${c.label}`} data-tv-move={c.key}>
                  <GripVertical size={16} className="shrink-0" /><span className="truncate font-medium">{c.label}</span>
                </button>
                <button className="p-1.5 rounded hover:bg-white/15" aria-label={`Smaller text: ${c.label}`} onClick={() => patch(c.key, { m: clamp(+(b.m / 1.12).toFixed(3), 0.3, 4) })}><Minus size={15} /></button>
                <span className="w-11 text-center tabular-nums text-xs" data-tv-mult={c.key}>{Math.round(b.m * 100)}%</span>
                <button className="p-1.5 rounded hover:bg-white/15" aria-label={`Bigger text: ${c.label}`} onClick={() => patch(c.key, { m: clamp(+(b.m * 1.12).toFixed(3), 0.3, 4) })}><Plus size={15} /></button>
                <button className="p-1.5 rounded hover:bg-white/15" aria-label={`Fit text: ${c.label}`} title="Fit text to the card" onClick={() => patch(c.key, { m: 1 })}><Maximize2 size={15} /></button>
                <button className="p-1.5 rounded hover:bg-white/15" aria-label={`Hide ${c.label}`} onClick={() => window.dispatchEvent(new CustomEvent("tv:hide-card", { detail: c.key }))}><EyeOff size={15} /></button>
              </div>
            )}
            <FitText mult={b.m * (zoom / 100)} card={c.key} editing={editing}>{c.node}</FitText>
            {editing && (
              <div className="absolute right-0 bottom-0 z-10 h-7 w-7 cursor-se-resize touch-none grid place-items-end p-1" onPointerDown={startDrag(c.key, "resize")} role="img" aria-label={`Resize ${c.label}`} title={`Drag to resize ${c.label}`} data-tv-resize={c.key}>
                <svg width="14" height="14" viewBox="0 0 14 14" className="text-muted"><path d="M13 5v8H5M13 9v4H9" stroke="currentColor" strokeWidth="2" fill="none" /></svg>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Sizes text to fill its card without spilling over, then applies the card's A- / A+ multiplier.
 * Re-fits when the card is resized or the content changes (each day's workout is a different length).
 */
function FitText({ children, mult, card, editing }: { children: ReactNode; mult: number; card: string; editing: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const multRef = useRef(mult);
  const [fit, setFit] = useState<number | null>(null);
  const [over, setOver] = useState(false);

  const measure = useCallback(() => {
    const o = box.current, i = inner.current;
    if (!o || !i) return;
    const W = o.clientWidth, H = o.clientHeight;
    if (!W || !H) return;
    // Fill the card, but never bigger than about 1/18 of the screen height (a short warm-up shouldn't be giant).
    let lo = 6, hi = Math.max(12, Math.min(window.innerWidth, window.innerHeight) * 0.058);
    for (let n = 0; n < 14; n++) {
      const mid = (lo + hi) / 2;
      i.style.fontSize = `${mid}px`;
      if (i.scrollHeight <= H && i.scrollWidth <= W) lo = mid; else hi = mid;
    }
    const best = Math.floor(lo * 10) / 10;
    i.style.fontSize = `${+(best * multRef.current).toFixed(1)}px`; // React may not touch the DOM if the value is unchanged
    setOver(i.scrollHeight > H + 1 || i.scrollWidth > W + 1);
    setFit(best);
  }, []);

  useLayoutEffect(() => {
    multRef.current = mult;
    const i = inner.current, o = box.current;
    if (i && o && fit) {
      i.style.fontSize = `${+(fit * mult).toFixed(1)}px`;
      const t = setTimeout(() => setOver(i.scrollHeight > o.clientHeight + 1 || i.scrollWidth > o.clientWidth + 1), 0);
      return () => clearTimeout(t);
    }
  }, [mult, fit]);

  useLayoutEffect(() => {
    const o = box.current;
    if (!o) return;
    const t = setTimeout(measure, 0);
    const ro = new ResizeObserver(() => measure());
    ro.observe(o);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, [measure, children]);

  return (
    <div className="flex-1 min-h-0 p-[1.8vmin]">
      <div ref={box} className="h-full w-full overflow-hidden">
        {/* While arranging, the text slides down under the card's top bar instead of re-sizing. */}
        <div ref={inner} data-tv-text={card} data-fit={fit ?? ""} data-over={over ? "1" : "0"}
          style={{ visibility: fit ? "visible" : "hidden", transform: editing ? "translateY(30px)" : undefined, transition: "transform 150ms" }} className="leading-snug">
          {children}
        </div>
      </div>
      {editing && over && <div className="absolute left-2 bottom-2 z-10 rounded-md bg-amber-500 text-black text-xs font-semibold px-2 py-1" style={{ fontSize: 13 }}>Text doesn&apos;t fit: make the card bigger or press −</div>}
    </div>
  );
}
