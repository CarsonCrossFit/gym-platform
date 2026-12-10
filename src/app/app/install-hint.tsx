"use client";
import { useEffect, useState } from "react";
import { Share, PlusSquare, X } from "lucide-react";
import { buttonClass } from "@/components/ui";

/** Tells phone users how to add the app to their home screen (iPhone needs Share > Add to Home Screen). */
export function InstallHint() {
  const [show, setShow] = useState<null | "ios" | "android">(null);
  const [prompt, setPrompt] = useState<Event & { prompt?: () => void } | null>(null);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
    if (standalone || localStorage.getItem("hide-install") === "1") return;
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) setShow("ios");
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as Event & { prompt?: () => void }); setShow("android"); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  if (!show) return null;
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 relative">
      <button onClick={() => { localStorage.setItem("hide-install", "1"); setShow(null); }} className="absolute right-2 top-2 p-2 text-muted" aria-label="Hide"><X size={16} /></button>
      <p className="font-semibold">Add the app to your home screen</p>
      {show === "ios" ? (
        <p className="text-sm text-muted mt-1 flex flex-wrap items-center gap-1">Tap <Share size={15} className="inline" /> <b>Share</b> at the bottom of Safari, then <PlusSquare size={15} className="inline" /> <b>Add to Home Screen</b>.</p>
      ) : (
        <button onClick={() => prompt?.prompt?.()} className={buttonClass("secondary", "md", "mt-2")}>Install app</button>
      )}
    </div>
  );
}
