"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

const newerThan = (s: string, since: string) => {
  const t = Date.parse(since);
  const [, up, , sk] = s.split("|");
  return [up, sk].some((x) => x && Date.parse(x) > t);
};

/**
 * Polls the score fingerprint for these workouts every few seconds while the screen is showing, and calls onChange
 * when a score is added, changed or removed anywhere (another coach, a member's phone, the kiosk). onChange can return
 * false to say "not now" (a panel is open); the change is then reported again on the next check.
 * `since` is when the page's data was read on the server, so a score saved while the page was loading isn't missed.
 * `active` (optional) is asked before each check, e.g. "is a leaderboard on screen?". Returns poke(): check now.
 */
export function useLiveScores(ids: string[], every: number, onChange: () => boolean | void, opts: { since?: string; active?: () => boolean } = {}) {
  const cb = useRef(onChange);
  const o = useRef(opts);
  const poke = useRef<() => void>(() => {});
  useEffect(() => { cb.current = onChange; o.current = opts; });
  const key = ids.filter(Boolean).join(",");
  useEffect(() => {
    if (!key) return;
    let last: string | null = null, busy = false, dead = false;
    const check = async () => {
      if (busy || dead || document.visibilityState !== "visible" || (o.current.active && !o.current.active())) return;
      busy = true;
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
      try {
        const r = await fetch(`/api/live/scores?w=${key}`, { cache: "no-store", signal: ac.signal });
        if (!r.ok) return;
        const { s } = (await r.json()) as { s: string };
        if (dead) return;
        // first look: anything saved after the page was read counts as a change
        if (last === null) last = o.current.since && newerThan(s, o.current.since) ? "" : s;
        if (s !== last && cb.current() !== false) last = s;
      } catch { /* offline or slow: try again next tick */ } finally { clearTimeout(t); busy = false; }
    };
    poke.current = () => { void check(); };
    void check();
    const i = setInterval(check, every);
    const vis = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", vis);
    return () => { dead = true; poke.current = () => {}; clearInterval(i); document.removeEventListener("visibilitychange", vis); };
  }, [key, every]);
  return () => poke.current();
}

/**
 * Drop-in for server pages: reloads the page data (not the page) when a score changes.
 * With `watch` (a CSS selector), it only checks while one of those elements is on screen, e.g. an open leaderboard.
 */
export function LiveScores({ workoutIds, every = 3000, watch, since }: { workoutIds: string[]; every?: number; watch?: string; since?: string }) {
  const router = useRouter();
  const seen = useRef(new Set<Element>());
  const poke = useLiveScores(workoutIds, every, () => { router.refresh(); }, {
    since, active: watch ? () => [...seen.current].some((el) => el.isConnected) : undefined,
  });
  const pokeRef = useRef(poke);
  useEffect(() => { pokeRef.current = poke; });
  useEffect(() => {
    if (!watch) return;
    const io = new IntersectionObserver((es) => {
      const was = seen.current.size > 0;
      es.forEach((e) => (e.isIntersecting ? seen.current.add(e.target) : seen.current.delete(e.target)));
      if (!was && seen.current.size > 0) pokeRef.current(); // a leaderboard just came on screen: check now
    });
    const all = () => document.querySelectorAll(watch).forEach((el) => io.observe(el));
    all();
    // leaderboards can appear later (a fold opened, a new score logged), so look again now and then
    const i = setInterval(all, 5000);
    return () => { clearInterval(i); io.disconnect(); };
  }, [watch]);
  return null;
}

/** A small "Live" mark for boards that update by themselves. */
export function LiveDot({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[0.7em] font-medium text-muted align-middle ${className}`} data-live title="Updates by itself as scores come in">
      <span className="relative inline-flex h-2 w-2"><span className="absolute inset-0 rounded-full bg-emerald-500 opacity-60 animate-ping" /><span className="relative h-2 w-2 rounded-full bg-emerald-500" /></span>
      Live
    </span>
  );
}
