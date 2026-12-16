"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Phone, PhoneOff } from "lucide-react";
import { Sheet } from "./sheet";
import { Button, Input } from "./ui";
import { callSetup, startCall } from "@/lib/call-actions";
import { OUT_STAGE, callLength } from "@/lib/call-rules";
import { prettyPhone } from "@/lib/utils";

// Call buttons. With phone calls on (Settings > Phone calls), a tap rings your own phone first and then the
// person, from the gym's number, and the call is logged. Otherwise it's a plain link to your phone's dialer.

const CallsOn = createContext(false);
export function CallsProvider({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <CallsOn.Provider value={on}>{children}</CallsOn.Provider>;
}

export function CallButton({ personId, name, phone, className, children, title, ...rest }: {
  personId: string; name: string; phone: string | null | undefined; className?: string; children: React.ReactNode; title?: string; "aria-label"?: string;
}) {
  const on = useContext(CallsOn);
  const [open, setOpen] = useState(false);
  if (!phone) return null;
  if (!on) return <a href={`tel:${phone}`} className={className} title={title} aria-label={rest["aria-label"]}>{children}</a>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} title={title} aria-label={rest["aria-label"]} data-call-button={personId}>{children}</button>
      {open && <CallSheet personId={personId} name={name} phone={phone} onClose={() => setOpen(false)} />}
    </>
  );
}

type Live = { status: string; outcome: string | null; answered_at: string | null; ended_at: string | null; duration_sec: number | null; finished_at: string | null };
const ENDED = ["ended", "you_missed", "they_missed", "failed"];

function CallSheet({ personId, name, phone, onClose }: { personId: string; name: string; phone: string; onClose: () => void }) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ myPhone: string; gymNumber: string | null; ready: boolean } | null>(null);
  const [mine, setMine] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [now, setNow] = useState(0);
  const refreshed = useRef(false);

  useEffect(() => {
    let gone = false;
    callSetup().then((s) => { if (!gone) { setSetup(s); setMine(s.myPhone); } }).catch(() => { if (!gone) setErr("Couldn't load. Try again."); });
    return () => { gone = true; };
  }, []);

  // follow the call every 1.5 s until it's over
  useEffect(() => {
    if (!callId) return;
    let stop = false;
    const tick = async () => {
      const r = await fetch(`/api/calls/${callId}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as Live | null;
      if (stop) return;
      if (r) setLive(r);
      setNow(Date.now());
      if (r && (r.finished_at || ENDED.includes(r.status))) {
        if (!refreshed.current) { refreshed.current = true; router.refresh(); }
        if (r.finished_at) return;
      }
      setTimeout(tick, 1500);
    };
    tick();
    return () => { stop = true; };
  }, [callId, router]);

  const go = async () => {
    setBusy(true); setErr(null);
    const r: { id?: string; error?: string } = await startCall(personId, mine).catch(() => ({ error: "Couldn't start the call. Try again." }));
    setBusy(false);
    if (r.error) setErr(r.error);
    else if (r.id) { setCallId(r.id); setLive({ status: "calling_you", outcome: null, answered_at: null, ended_at: null, duration_sec: null, finished_at: null }); }
  };

  const status = live?.status ?? "";
  const over = !!live && (!!live.finished_at || ENDED.includes(status));
  const talking = status === "talking" && live?.answered_at;
  const secs = talking ? Math.max(0, Math.round((now - new Date(live!.answered_at!).getTime()) / 1000)) : live?.duration_sec ?? 0;

  return (
    <Sheet open onClose={onClose} title={`Call ${name}`}>
      {!setup && !err && <p className="text-sm text-muted">Getting ready…</p>}
      {setup && !setup.ready && (
        <div className="space-y-3">
          <p className="text-sm">Calls through the gym number aren&apos;t set up yet.</p>
          <a href={`tel:${phone}`} className="flex h-12 items-center justify-center gap-2 rounded-lg border border-line-strong font-medium"><Phone size={18} />Call {prettyPhone(phone)} from my phone</a>
        </div>
      )}
      {setup?.ready && !callId && (
        <div className="space-y-4">
          <p className="text-sm text-muted">We ring your phone first. Answer and press 1, then we call {name} at {prettyPhone(phone)}. They see the gym&apos;s number{setup.gymNumber ? ` (${setup.gymNumber})` : ""}.</p>
          <label className="block">
            <span className="block text-sm font-medium mb-1.5">Your phone</span>
            <Input type="tel" value={mine} onChange={(e) => setMine(e.target.value)} placeholder="(310) 555-0100" autoComplete="tel" data-testid="call-my-phone" />
          </label>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <Button className="w-full" onClick={go} busy={busy ? "Calling…" : undefined} data-testid="call-start"><Phone size={18} />Call now</Button>
          <a href={`tel:${phone}`} className="block text-center text-sm text-muted underline">Use my phone&apos;s dialer instead</a>
        </div>
      )}
      {callId && (
        <div className="space-y-4 text-center" data-testid="call-live" data-status={status} data-over={over ? "1" : "0"}>
          <div className={`mx-auto grid size-16 place-items-center rounded-full ${over ? "bg-zinc-100 text-muted" : "bg-brand-soft text-brand-strong"}`}>
            {over ? <PhoneOff size={28} aria-hidden /> : <Phone size={28} aria-hidden className={talking ? "" : "animate-pulse"} />}
          </div>
          <p className="text-base font-medium" role="status">{OUT_STAGE[status] ?? "Calling…"}</p>
          {(talking || (over && (live?.duration_sec ?? 0) > 0)) && <p className="text-3xl font-semibold tabular-nums" data-testid="call-timer">{callLength(secs)}</p>}
          {over && <Button variant="outline" className="w-full" onClick={onClose}>Done</Button>}
        </div>
      )}
    </Sheet>
  );
}
