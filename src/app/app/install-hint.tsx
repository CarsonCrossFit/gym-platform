"use client";
import { useEffect, useState } from "react";
import { Share, PlusSquare, X, Smartphone } from "lucide-react";
import { buttonClass } from "@/components/ui";

const KEY = "hide-install-until";
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Tells phone users how to add the app to their home screen (iPhone needs Share > Add to Home Screen;
 * Android gets an Install button). Shown near the top of Home in the browser, never inside the installed app.
 * "Hide" snoozes it for 2 weeks (so someone who removes the app later sees it again). `always` = the Me page row.
 */
export function InstallHint({ always = false }: { always?: boolean }) {
  const [show, setShow] = useState<null | "ios" | "android" | "other">(null);
  const [prompt, setPrompt] = useState<Event & { prompt?: () => void } | null>(null);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    if (isStandalone()) return;
    localStorage.removeItem("hide-install");   // the old "hide forever"
    const snoozed = !always && Number(localStorage.getItem(KEY) || 0) > Date.now();
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as Event & { prompt?: () => void }); if (!snoozed) setShow("android"); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    if (!snoozed) window.setTimeout(() => setShow((s) => s ?? (isIos() ? "ios" : always ? "other" : null)), 0);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [always]);
  if (!show) return null;
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 relative" data-testid="install-hint">
      {!always && <button onClick={() => { localStorage.setItem(KEY, String(Date.now() + 14 * 86400000)); setShow(null); }} className="absolute right-1 top-1 grid h-11 w-11 place-items-center text-muted" aria-label="Hide for now"><X size={16} /></button>}
      <p className="font-semibold flex items-center gap-2 pr-8"><Smartphone size={18} className="text-brand-strong" aria-hidden />Add the app to your home screen</p>
      {show === "ios" ? (
        <p className="text-sm text-muted mt-1">In Safari, tap <Share size={15} className="inline align-[-2px]" aria-hidden /> <b>Share</b>, then <PlusSquare size={15} className="inline align-[-2px]" aria-hidden /> <b>Add to Home Screen</b>. It opens full screen, like a regular app.</p>
      ) : show === "android" ? (
        <button onClick={() => prompt?.prompt?.()} className={buttonClass("secondary", "md", "mt-2")}>Install app</button>
      ) : (
        <p className="text-sm text-muted mt-1">Open your browser&apos;s menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>
      )}
    </div>
  );
}
