"use client";
import { useEffect, useState } from "react";
import { toast } from "./toast";
import { useRouter } from "next/navigation";
import { WifiOff } from "lucide-react";

/**
 * Small things every screen gets:
 * - a "You're offline" banner when the connection drops; when it's back the page reloads its data by itself
 * - on phones, the field you're typing in scrolls into view above the keyboard
 */
export function PhoneHelpers() {
  const router = useRouter();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => { setOffline(false); router.refresh(); };
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    if (!navigator.onLine) window.setTimeout(down, 0);
    return () => { window.removeEventListener("offline", down); window.removeEventListener("online", up); };
  }, [router]);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || !el.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select")) return;
      if (!window.matchMedia("(max-width: 639px), (pointer: coarse)").matches) return;
      // wait for the keyboard to finish opening, then bring the field (and its button just below) into view
      window.setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);
  useEffect(() => {
    // a faded (disabled) button that has a reason: tapping it says why instead of doing nothing
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[aria-disabled="true"]') as HTMLElement | null;
      if (!el) return;
      e.preventDefault(); e.stopPropagation();
      const why = el.dataset.why || el.getAttribute("title");
      if (why) toast(why, { tone: "error" });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  if (!offline) return null;
  return (
    <div role="status" data-testid="offline-banner" className="fixed inset-x-0 top-0 z-[70] pt-safe">
      <div className="mx-auto mt-2 flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-white shadow-[var(--shadow-float)]">
        <WifiOff size={16} aria-hidden />You&apos;re offline. We&apos;ll keep trying.
      </div>
    </div>
  );
}

/** A short buzz on phones that support it (check-in, booking). */
export function buzz() {
  try { navigator.vibrate?.(30); } catch { /* not supported */ }
}
