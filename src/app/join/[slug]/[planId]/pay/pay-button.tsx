"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { Loader2 } from "lucide-react";
import { goToPayment } from "../actions";

export function PayButton({ slug, planId, disabled }: { slug: string; planId: string; disabled: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Button size="lg" className="w-full h-12 text-base" disabled={disabled || pending} onClick={() => start(async () => { const r = await goToPayment(slug, planId); if (r?.error) setErr(r.error); })}>
        {pending && <Loader2 size={18} className="animate-spin" />}{disabled ? "Sign the waiver first" : "Continue to secure payment"}
      </Button>
      {err && <p className="mt-2 text-sm text-red-600" role="alert">{err}</p>}
    </>
  );
}
