"use client";
import { useEffect, useState } from "react";
import { BellRing, BellOff, Loader2 } from "lucide-react";
import { pushPublicKey, savePushSubscription, removePushSubscription } from "@/lib/booking-actions";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Turn phone notifications on/off (waitlist spots, class changes). iPhone needs the app added to the home screen first. */
export function PushToggle() {
  const [state, setState] = useState<"loading" | "unsupported" | "ios-install" | "off" | "on" | "denied">("loading");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(ios && !standalone ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(await pushPublicKey()) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await savePushSubscription(j, navigator.userAgent);
      setState("on");
    } finally { setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
      setState("off");
    } finally { setBusy(false); }
  };

  const text = {
    loading: "Checking…", unsupported: "This browser can't show notifications. You'll still see updates in the app.",
    "ios-install": "On iPhone: add the app to your home screen first (Share → Add to Home Screen), then open it from there to turn this on.",
    denied: "Notifications are blocked for this site. Turn them on in your phone's settings for this browser.",
    off: "Get a ping when a waitlist spot opens or a class changes.", on: "On for this phone. We'll ping you about waitlist spots and class changes.",
  }[state];
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-strong">{state === "on" ? <BellRing size={18} /> : <BellOff size={18} />}</div>
      <div className="flex-1"><p className="font-medium">Notifications</p><p className="text-xs text-muted">{text}</p></div>
      {(state === "off" || state === "on") && (
        <button onClick={state === "on" ? turnOff : turnOn} disabled={busy} role="switch" aria-checked={state === "on"} aria-label="Notifications"
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${state === "on" ? "bg-brand" : "bg-zinc-300"}`}>
          {busy ? <Loader2 size={14} className="absolute inset-0 m-auto animate-spin text-white" /> : <span className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition ${state === "on" ? "translate-x-5" : ""}`} />}
        </button>
      )}
    </div>
  );
}
