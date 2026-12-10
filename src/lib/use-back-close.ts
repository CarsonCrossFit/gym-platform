"use client";
import { useEffect, useRef } from "react";
import type React from "react";

/*
 * Phone back button / iPhone back swipe closes an open sheet, menu or dialog first instead of leaving the page.
 * While one is open, an extra history entry (same address) sits on top. Back pops it and closes the sheet.
 * Closing any other way (X, Escape, Save) takes that entry off again, so Back still leaves the page next time.
 */

type SheetState = { gymosSheet?: string } | null;
const top = () => (window.history.state as SheetState)?.gymosSheet;

// a quiet Back (taking our own entry off) must finish before the next sheet adds one
let settled: Promise<void> = Promise.resolve();
function quietBack() {
  settled = new Promise((resolve) => {
    const done = () => { window.removeEventListener("popstate", done); window.clearTimeout(t); resolve(); };
    const t = window.setTimeout(done, 400);
    window.addEventListener("popstate", done);
    window.history.back();
  });
}

let leaving = false;
/**
 * Go to another page from inside an open sheet or menu. The sheet's history entry is reused for the new page,
 * so Back from there returns here (and not to the same page twice).
 */
export function leaveSheetTo(router: { replace: (href: string) => void }, href: string) {
  leaving = true;
  router.replace(href);
  window.setTimeout(() => { leaving = false; }, 0);
}

export function useBackToClose(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; }, [close]);
  useEffect(() => {
    if (!open) return;
    const key = Math.random().toString(36).slice(2);
    let pushed = false, popped = false, gone = false;
    // waits a moment, so React's dev double-run (mount, unmount, mount) leaves no stray entries
    settled.then(() => { if (gone) return; window.history.pushState({ gymosSheet: key }, ""); pushed = true; });
    const onPop = () => {
      if (!pushed || popped || top() === key) return;
      popped = true;
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      gone = true;
      window.removeEventListener("popstate", onPop);
      if (pushed && !popped && !leaving && top() === key) quietBack();
    };
  }, [open]);
}

/** onClickCapture for a sheet or menu: a tap on a link inside it goes there with leaveSheetTo. */
export function leaveOnLinkClick(router: { replace: (href: string) => void }) {
  return (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    const url = new URL(a.href, window.location.href);
    if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
    e.preventDefault();
    leaveSheetTo(router, url.pathname + url.search + url.hash);
  };
}
