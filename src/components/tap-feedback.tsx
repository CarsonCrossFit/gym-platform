"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Code that changes the page itself (router.push) calls this so the loading bar shows straight away. */
export function startNav() {
  window.dispatchEvent(new Event("gymos:nav-start"));
}

/**
 * Every tap shows something at once:
 * - tapping a link to another screen starts a thin loading bar at the top and dims what you tapped, until the new screen is in
 * - tapping a button that then waits (it turns disabled or busy) shows a small spinner on it until it's done
 * - a form's Save/Send button can't be sent twice by a quick second tap
 */
export function TapFeedback() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}

// Screens that must never load ahead of a tap (they change something just by opening).
const NO_WARM = /^\/(api|auth|switch|logout|sign-out|u|r|app-icon)(\/|$)|\/export(\/|$)/;

function Inner() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const key = `${pathname}?${search.toString()}`;
  const here = useRef(key);
  // the screen we were on when the tap happened; once the address changes, the new screen is in
  const [from, setFrom] = useState<string | null>(null);
  const tapped = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const rescue = useRef<number | undefined>(undefined);

  // the new screen arrived: undim the tapped link and let the bar finish
  useEffect(() => {
    here.current = key;
    tapped.current?.removeAttribute("data-nav-pressed");
    tapped.current = null;
    window.clearTimeout(timer.current);
    // the screen arrived: no rescue needed, unless it's only the loading outline
    if (!document.querySelector("[data-page-skeleton]")) window.clearTimeout(rescue.current);
    const t = window.setTimeout(() => setFrom(null), 250);
    return () => window.clearTimeout(t);
  }, [key]);

  useEffect(() => {
    const begin = (el: HTMLElement | null) => {
      tapped.current?.removeAttribute("data-nav-pressed");
      tapped.current = el;
      el?.setAttribute("data-nav-pressed", "");
      setFrom(here.current);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => { setFrom(null); tapped.current?.removeAttribute("data-nav-pressed"); }, 15000);
      // a screen stuck on its loading outline (for example a new version went live mid-tap) is loaded again in full
      const target = el instanceof HTMLAnchorElement ? el.href : null;
      window.clearTimeout(rescue.current);
      rescue.current = window.setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        const stuck = !!document.querySelector("[data-page-skeleton]");
        const notThere = !!target && new URL(target).pathname + new URL(target).search !== location.pathname + location.search;
        if (target && (stuck || notThere)) window.location.assign(target);
        else if (stuck) window.location.reload();
      }, 8000);
    };
    const onNav = () => begin(null);
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const a = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (a) {
        if (a.target && a.target !== "_self") return;
        if (a.hasAttribute("download") || a.dataset.noNav !== undefined) return;
        const url = new URL(a.href, location.href);
        if (url.origin !== location.origin) return;
        if (url.pathname === location.pathname && url.search === location.search) return; // same screen (or just a #section)
        begin(a);
        return;
      }
      const btn = target?.closest?.("button") as HTMLButtonElement | null;
      if (!btn || btn.getAttribute("aria-disabled") === "true") return;
      // a second quick tap on a form's send button does nothing while the first is on its way
      if (btn.type === "submit" && btn.form) {
        const last = Number(btn.dataset.sentAt ?? 0);
        if (Date.now() - last < 1500) { e.preventDefault(); e.stopPropagation(); return; }
        btn.dataset.sentAt = String(Date.now());
      }
      // if the button starts waiting (disabled or busy) within a moment, show a spinner on it until it's free again
      watch(btn);
    };
    // changing anything in the form (fixing a mistake) lets it be sent again straight away
    const onEdit = (e: Event) => {
      const form = (e.target as HTMLElement | null)?.closest?.("form");
      form?.querySelectorAll<HTMLButtonElement>("button[data-sent-at]").forEach((b) => b.removeAttribute("data-sent-at"));
    };
    // Load a menu screen as soon as the pointer rests on it (or a finger touches it), so the tap opens it at once.
    const warmed = new Map<string, number>();
    let hover: number | undefined;
    // Links don't load ahead just for being on screen (see components/link.tsx): menu screens load when the pointer
    // rests on them or a finger touches them.
    const warm = (a: HTMLAnchorElement | null) => {
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.dataset.noNav !== undefined) return;
      if (!a.closest("nav, [data-prefetch]")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || NO_WARM.test(url.pathname)) return;
      const href = url.pathname + url.search;
      if (href === location.pathname + location.search || Date.now() - (warmed.get(href) ?? 0) < 20000) return;
      warmed.set(href, Date.now());
      router.prefetch(href);
    };
    const linkOf = (e: Event) => (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const a = linkOf(e);
      window.clearTimeout(hover);
      if (a) hover = window.setTimeout(() => warm(a), 60);
    };
    const onDown = (e: PointerEvent) => { if (e.pointerType !== "mouse") warm(linkOf(e)); };
    const onFocus = (e: FocusEvent) => warm(linkOf(e));
    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("pointerdown", onDown, { passive: true, capture: true });
    document.addEventListener("focusin", onFocus);
    window.addEventListener("gymos:nav-start", onNav);
    document.addEventListener("click", onClick, true);
    document.addEventListener("input", onEdit, true);
    document.addEventListener("change", onEdit, true);
    return () => {
      window.clearTimeout(hover);
      document.removeEventListener("pointerover", onOver); document.removeEventListener("pointerdown", onDown, { capture: true }); document.removeEventListener("focusin", onFocus);
      window.removeEventListener("gymos:nav-start", onNav); document.removeEventListener("click", onClick, true);
      document.removeEventListener("input", onEdit, true); document.removeEventListener("change", onEdit, true);
    };
  }, [router]);

  if (from === null) return null;
  return (
    <div aria-hidden data-testid="nav-bar" className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-[3px]">
      <div className={from === key ? "nav-bar-going h-full bg-brand" : "nav-bar-done h-full bg-brand"} />
    </div>
  );
}

const busy = (b: HTMLButtonElement) => b.disabled || b.getAttribute("aria-busy") === "true";
/** The text boxes next to a button (its form, or the row it sits in), to notice when a send clears them. */
const fieldsNear = (b: HTMLButtonElement) => Array.from((b.form ?? b.parentElement)?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=hidden]), textarea") ?? []);
function watch(btn: HTMLButtonElement) {
  let tries = 0;
  const fields = fieldsNear(btn);
  const before = fields.map((f) => f.value);
  // a send that clears its box is finished, even if the button now stays disabled because the box is empty
  const cleared = () => fields.some((f, i) => f.isConnected && f.value !== before[i]);
  const check = () => {
    if (!btn.isConnected) return;
    if (busy(btn)) {
      // it already shows its own spinner (Button busy): leave it alone
      if (!btn.querySelector(".animate-spin")) btn.setAttribute("data-waiting", "");
      const free = window.setInterval(() => {
        if (!btn.isConnected || !busy(btn) || cleared()) { btn.removeAttribute("data-waiting"); window.clearInterval(free); }
      }, 100);
      window.setTimeout(() => { btn.removeAttribute("data-waiting"); window.clearInterval(free); }, 30000);
      return;
    }
    if (++tries < 8) window.setTimeout(check, 40);
  };
  window.setTimeout(check, 0);
}
