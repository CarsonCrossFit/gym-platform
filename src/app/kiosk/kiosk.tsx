"use client";
import { buzz } from "@/components/phone-helpers";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/link";
import jsQR from "jsqr";
import { Logo } from "@/components/theme";
import { Avatar, Badge } from "@/components/ui";
import { kioskSearch, kioskStart, kioskFinish, kioskByCode, type KioskResult } from "./actions";
import { QrCode, Search, X, Loader2, CheckCircle2, AlertTriangle, Dumbbell, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";

type Hit = { id: string; name: string; photo: string | null };

/**
 * Front-desk tablet check-in. Members type their name or hold up the QR code from their app.
 * A USB / Bluetooth barcode scanner also works: it "types" the code into the search box.
 */
export function Kiosk({ gymName, logo, tz }: { gymName: string; logo: string | null; tz: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<KioskResult | null>(null);
  const [scan, setScan] = useState(false);
  const [clock, setClock] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => { setResult(null); setQ(""); setHits([]); setBusy(false); setTimeout(() => input.current?.focus(), 50); }, []);
  const show = useCallback((r: KioskResult) => {
    setResult(r); setBusy(false); setScan(false);
    if (r.kind === "welcome") buzz();
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(reset, r.kind === "welcome" ? 5000 : r.kind === "error" ? 8000 : 30000);
  }, [reset]);

  useEffect(() => {
    const t = () => setClock(new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }));
    t(); const i = setInterval(t, 15000); return () => clearInterval(i);
  }, [tz]);
  useEffect(() => {
    if (/^gymos-checkin:/i.test(q.trim())) return;
    const h = setTimeout(async () => setHits(q.trim().length >= 2 ? await kioskSearch(q) : []), 180);
    return () => clearTimeout(h);
  }, [q]);

  const byCode = async (code: string) => { setBusy(true); show(await kioskByCode(code)); };
  const pick = async (id: string) => { setBusy(true); show(await kioskStart(id)); };
  const choose = async (personId: string, sessionId: string | null) => { setBusy(true); show(await kioskFinish(personId, sessionId)); };

  return (
    <div className="min-h-dvh bg-[#0f0f12] text-white flex flex-col select-none">
      <header className="flex items-center gap-3 px-4 sm:px-6 min-h-20">
        <Logo name={gymName} logo={logo} size={40} />
        <p className="min-w-0 truncate text-xl font-bold">{gymName}</p>
        <p className="ml-auto shrink-0 text-2xl font-semibold tabular-nums text-white/80">{clock}</p>
        <Link href="/admin/schedule" className="ml-2 sm:ml-4 shrink-0 size-[44px] grid place-items-center rounded-lg text-white/40 hover:text-white" aria-label="Exit kiosk" title="Exit kiosk"><LogOut size={18} /></Link>
      </header>

      <main className="flex-1 flex flex-col items-center px-6 pb-10">
        {!result ? (
          <div className="w-full max-w-2xl mt-6">
            <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-center">Welcome in! 👋</h1>
            <p className="text-center text-white/60 mt-2 text-lg">Type your name or scan your code to check in.</p>
            <form className="mt-8 relative" onSubmit={(e) => { e.preventDefault(); if (/^gymos-checkin:/i.test(q.trim())) byCode(q); else if (hits[0]) pick(hits[0].id); }}>
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-white/40" size={26} />
              <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Your name"
                autoComplete="off" autoCorrect="off" spellCheck={false} aria-label="Your name"
                className="w-full h-20 rounded-lg bg-white/10 pl-16 pr-16 text-3xl font-semibold placeholder:text-white/30 focus:outline-none focus:ring-4 ring-brand" />
              {q && <button type="button" onClick={() => { setQ(""); input.current?.focus(); }} className="absolute right-4 top-1/2 -translate-y-1/2 h-12 w-12 grid place-items-center text-white/50" aria-label="Clear"><X size={24} /></button>}
            </form>
            {busy && <div className="mt-8 flex justify-center"><Loader2 className="animate-spin text-white/60" size={36} /></div>}
            <div className="mt-4 grid sm:grid-cols-2 gap-3">
              {hits.map((h) => (
                <button key={h.id} onClick={() => pick(h.id)} disabled={busy}
                  className="flex items-center gap-4 rounded-lg bg-white/10 hover:bg-white/15 transition p-4 text-left">
                  <Avatar name={h.name} src={h.photo} size={56} />
                  <span className="text-2xl font-semibold">{h.name}</span>
                </button>
              ))}
            </div>
            {q.trim().length >= 2 && !hits.length && !busy && <p className="mt-6 text-center text-white/50 text-lg">No match yet. Try your first name, or ask the front desk.</p>}
            <div className="mt-10 flex justify-center">
              <button onClick={() => setScan(true)} className="h-16 px-8 rounded-lg bg-brand text-brand-fg text-xl font-bold inline-flex items-center gap-3 transition">
                <QrCode size={26} />Scan my code
              </button>
            </div>
          </div>
        ) : result.kind === "welcome" ? (
          <button onClick={reset} className="mt-10 w-full max-w-2xl rounded-[2rem] bg-emerald-500/15 border border-emerald-400/40 p-10 text-center">
            <div className="flex justify-center"><Avatar name={result.first_name} src={result.photo} size={112} /></div>
            <CheckCircle2 className="mx-auto mt-6 text-emerald-400" size={56} />
            <p className="mt-3 text-5xl font-black">Welcome back, {result.first_name}!</p>
            <p className="mt-3 text-2xl text-white/80">{result.line}</p>
            {result.flags.length > 0 && <div className="mt-6 flex flex-wrap justify-center gap-2">{result.flags.map((f) => <Badge key={f.label} tone={f.tone as "yellow"} className="text-base px-3 py-1">{f.label}</Badge>)}</div>}
            <p className="mt-8 text-white/40">Tap to check in someone else</p>
          </button>
        ) : result.kind === "choose" ? (
          <div className="mt-8 w-full max-w-2xl text-center">
            <div className="flex justify-center"><Avatar name={result.first_name} src={result.photo} size={88} /></div>
            <p className="mt-4 text-4xl font-black">Hi {result.first_name}! Which class?</p>
            <div className="mt-6 space-y-3">
              {result.choices.map((c) => (
                <button key={c.id} disabled={busy} onClick={() => choose(result.person_id, c.id)}
                  className="w-full h-20 rounded-lg bg-white/10 hover:bg-white/15 text-2xl font-semibold flex items-center justify-between px-6 transition">
                  <span>{c.label}</span>{c.full && <span className="text-base text-amber-300">Full: coach will fit you in</span>}
                </button>
              ))}
              <button disabled={busy} onClick={() => choose(result.person_id, null)} className="w-full h-16 rounded-lg border border-white/20 text-xl font-semibold inline-flex items-center justify-center gap-2"><Dumbbell size={22} />Open gym / just training</button>
              <button onClick={reset} className="w-full h-14 text-white/50 text-lg">Not me</button>
            </div>
          </div>
        ) : (
          <button onClick={reset} className="mt-12 w-full max-w-2xl rounded-[2rem] bg-amber-500/15 border border-amber-400/40 p-10 text-center">
            <AlertTriangle className="mx-auto text-amber-300" size={56} />
            <p className="mt-4 text-3xl font-bold">{result.message}</p>
            <p className="mt-8 text-white/40">Tap to go back</p>
          </button>
        )}
      </main>
      {scan && <Scanner onCode={byCode} onClose={() => { setScan(false); setTimeout(() => input.current?.focus(), 50); }} />}
    </div>
  );
}

/** Camera QR reader (works on iPad and Android tablets). */
function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const done = useRef(false);
  const cb = useRef(onCode);
  useEffect(() => { cb.current = onCode; }, [onCode]);
  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0;
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } }, audio: false });
        const v = video.current!;
        v.srcObject = stream; v.setAttribute("playsinline", "true"); await v.play();
        const tick = () => {
          if (done.current) return;
          if (v.readyState >= 2 && g) {
            const w = 640, h = Math.round((v.videoHeight / v.videoWidth) * 640) || 480;
            canvas.width = w; canvas.height = h;
            g.drawImage(v, 0, 0, w, h);
            const code = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
            if (code?.data && /^gymos-checkin:/i.test(code.data)) { done.current = true; cb.current(code.data); return; }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setErr("The camera isn't available. Allow camera access for this site in the browser settings, or search your name.");
      }
    })();
    return () => { cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [facing]);
  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-6">
      <p className="text-3xl font-bold mb-2">Hold your code up to the camera</p>
      <p className="text-white/60 mb-6 text-lg">Open the app → Check in</p>
      {err ? <p className="text-xl text-amber-300 max-w-lg text-center">{err}</p> : (
        <div className="relative w-full max-w-lg aspect-[4/3] rounded-3xl overflow-hidden bg-black">
          <video ref={video} muted className={cn("h-full w-full object-cover", facing === "user" && "-scale-x-100")} />
          <div className="absolute inset-10 border-4 border-white/70 rounded-3xl" />
        </div>
      )}
      <div className="mt-6 flex gap-3">
        <button onClick={() => setFacing(facing === "user" ? "environment" : "user")} className="h-14 px-6 rounded-lg bg-white/10 text-lg font-semibold">Switch camera</button>
        <button onClick={onClose} className="h-14 px-6 rounded-lg bg-white text-black text-lg font-semibold">Cancel</button>
      </div>
    </div>
  );
}
