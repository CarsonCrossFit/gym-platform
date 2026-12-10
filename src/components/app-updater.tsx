"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID ?? "";

async function liveVersion(): Promise<string | null> {
  try {
    const r = await fetch("/api/version", { cache: "no-store" });
    return r.ok ? ((await r.json()) as { v?: string }).v || null : null;
  } catch { return null; }
}

// Set when the person types into a field, cleared when a form is sent: a reload now would lose what they typed.
let edited = false;
if (typeof window !== "undefined") {
  document.addEventListener("input", (e) => { if ((e.target as HTMLElement)?.matches?.("input, textarea, [contenteditable=true]")) edited = true; }, true);
  document.addEventListener("submit", () => { edited = false; }, true);
}

/** True when a reload would interrupt the person (typing, a sheet open, or unsent text). */
function typing() {
  const a = document.activeElement as HTMLElement | null;
  if (a?.matches("input, textarea, select, [contenteditable=true]")) return true;
  if (document.querySelector("[role=dialog]")) return true;
  if (edited) return true;
  return Array.from(document.querySelectorAll("textarea")).some((t) => t.value.trim() !== "");
}

const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Keeps open apps on the newest version:
 * - when the app opens or comes back to the front, it checks whether a new version went live and reloads itself
 *   (or, if you're in the middle of typing, shows a "New version" bar to tap when you're ready)
 * - in the installed (home-screen) app, pulling down at the top of a page refreshes it, like a browser would
 */
export function AppUpdater() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [pull, setPull] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const checking = useRef(false);
  const path = usePathname();
  useEffect(() => { edited = false; }, [path]);

  useEffect(() => {
    const check = async () => {
      if (checking.current || document.visibilityState !== "visible") return;
      checking.current = true;
      const v = await liveVersion();
      checking.current = false;
      if (!v || !MINE || v === MINE) return;
      if (typing()) setReady(true);
      else window.location.reload();
    };
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    window.addEventListener("pageshow", onVis);
    const t = window.setInterval(check, 10 * 60 * 1000);
    check();
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      window.removeEventListener("pageshow", onVis);
      window.clearInterval(t);
    };
  }, []);

  // pull down to refresh, installed app only (browsers already have their own)
  useEffect(() => {
    if (!standalone() && localStorage.getItem("gymos-pull-test") !== "1") return;
    let startY = 0, active = false, dist = 0;
    const scrolledInside = (el: HTMLElement | null) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.getAttribute("role") === "dialog") return true;
        if (n.scrollTop > 0) return true;
      }
      return false;
    };
    const down = (e: TouchEvent) => {
      active = window.scrollY <= 0 && e.touches.length === 1 && !scrolledInside(e.target as HTMLElement);
      startY = e.touches[0].clientY; dist = 0;
    };
    const move = (e: TouchEvent) => {
      if (!active) return;
      dist = Math.max(0, e.touches[0].clientY - startY);
      if (window.scrollY > 0) { active = false; dist = 0; }
      setPull(Math.min(dist, 110));
    };
    const up = async () => {
      if (!active) return;
      active = false;
      const go = dist > 75;
      setPull(0);
      if (!go) return;
      setSpinning(true);
      const v = await liveVersion();
      if (v && MINE && v !== MINE) { window.location.reload(); return; }
      router.refresh();
      window.setTimeout(() => setSpinning(false), 700);
    };
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", up);
    document.addEventListener("touchcancel", up);
    return () => {
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", up);
      document.removeEventListener("touchcancel", up);
    };
  }, [router]);

  return (
    <>
      {(pull > 10 || spinning) && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[65] flex justify-center pt-safe" aria-hidden>
          <div className="mt-2 grid h-10 w-10 place-items-center rounded-full bg-surface shadow-[var(--shadow-float)] border border-line"
            style={{ transform: `translateY(${spinning ? 24 : Math.min(pull, 110) * 0.5}px)` }}>
            <RefreshCw size={18} className={cn("text-brand-strong", spinning && "animate-spin")} style={spinning ? undefined : { transform: `rotate(${pull * 3}deg)`, opacity: Math.min(1, pull / 75) }} />
          </div>
        </div>
      )}
      {ready && (
        <div role="status" data-testid="update-bar" className="fixed inset-x-0 bottom-0 z-[66] flex justify-center pb-safe">
          <button type="button" onClick={() => window.location.reload()}
            className="mb-20 inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-medium text-white shadow-[var(--shadow-float)]">
            <RefreshCw size={16} aria-hidden />New version ready. Tap to refresh
          </button>
        </div>
      )}
    </>
  );
}
