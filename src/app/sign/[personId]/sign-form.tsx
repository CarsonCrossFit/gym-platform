"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Field } from "@/components/ui";
import { signWaiver } from "./actions";
import { Loader2, Eraser, CheckCircle2 } from "lucide-react";

type SignInput = Parameters<typeof signWaiver>[0];
type SignResult = { error?: string; ok?: boolean; id?: string };

/** Waiver signature pad. `submit` swaps in another save action (the public guest waiver uses one keyed by its link). */
export function SignForm({ personId, templateId, minor, defaultName, guardianDefault, back, submit, guest }: {
  personId: string; templateId: string; minor: boolean; defaultName: string; guardianDefault: boolean; back: string;
  submit?: (input: SignInput) => Promise<SignResult>; guest?: boolean;
}) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const [name, setName] = useState(defaultName);
  const [guardian, setGuardian] = useState(guardianDefault);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const c = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    const fit = () => {
      const r = c.getBoundingClientRect();
      c.width = r.width * ratio; c.height = r.height * ratio;
      const ctx = c.getContext("2d")!;
      ctx.scale(ratio, ratio); ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111";
    };
    fit();
    let drawing = false, last: { x: number; y: number } | null = null;
    const pos = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => { drawing = true; last = pos(e); c.setPointerCapture(e.pointerId); e.preventDefault(); };
    const move = (e: PointerEvent) => {
      if (!drawing || !last) return;
      const p = pos(e); const ctx = c.getContext("2d")!;
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; setDrawn(true); e.preventDefault();
    };
    const up = () => { drawing = false; last = null; };
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    return () => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, []);

  const clear = () => { const c = canvas.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); setDrawn(false); };

  if (done) {
    return (
      <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
        <CheckCircle2 className="mx-auto text-emerald-600" size={40} />
        <p className="text-lg font-semibold">Signed. Thank you!</p>
        <p className="text-sm text-emerald-900">{guest ? "You're all set. Just come in and say hi at the front desk." : "A copy is saved to the profile."}</p>
        {!guest && <div className="flex justify-center gap-2">
          <a href={`/api/waivers/${done}/pdf`} target="_blank" className="h-11 inline-flex items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold">View PDF</a>
          <Button size="lg" onClick={() => { router.replace(back); router.refresh(); }}>Done</Button>
        </div>}
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-4">
      <label className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4 cursor-pointer">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-5 w-5 accent-[var(--brand)]" />
        <span className="text-sm">I have read and agree to this waiver. I understand my typed name and signature below are a legal signature.</span>
      </label>
      <Field label={guardian ? "Parent / guardian full name" : "Your full name"}>
        <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </Field>
      {!minor && (
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={guardian} onChange={(e) => setGuardian(e.target.checked)} /> I&apos;m signing as a parent or guardian
        </label>
      )}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-sm font-medium">Sign here</span>
          <button type="button" onClick={clear} className="text-sm text-muted inline-flex items-center gap-1"><Eraser size={14} />Clear</button>
        </div>
        <canvas ref={canvas} className="w-full h-44 rounded-2xl border-2 border-dashed border-zinc-300 bg-white touch-none" aria-label="Signature pad" />
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-bg/90 backdrop-blur pb-safe">
        <Button size="lg" className="w-full" disabled={!agree || !drawn || !name.trim() || busy} onClick={async () => {
          setBusy(true); setErr("");
          const r: SignResult = await (submit ?? signWaiver)({ personId, templateId, signerName: name, relation: guardian || minor ? "guardian" : "self", png: canvas.current!.toDataURL("image/png") });
          setBusy(false);
          if (r.error) setErr(r.error); else if (r.id) setDone(r.id);
        }}>{busy && <Loader2 size={18} className="animate-spin" />}Agree and sign</Button>
      </div>
    </div>
  );
}
