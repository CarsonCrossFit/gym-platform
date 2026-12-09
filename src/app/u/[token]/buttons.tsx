"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { CheckCircle2, Loader2 } from "lucide-react";
import { setSubscription } from "./actions";

export function UnsubButtons({ token, unsubscribed, gymName }: { token: string; unsubscribed: boolean; gymName: string }) {
  const [off, setOff] = useState(unsubscribed);
  const [pending, start] = useTransition();
  return off ? (
    <div className="space-y-3">
      <p className="inline-flex items-center gap-2 text-emerald-700 font-medium"><CheckCircle2 size={18} />You&apos;re unsubscribed.</p>
      <Button variant="outline" size="lg" className="w-full" disabled={pending} onClick={() => start(async () => { if ((await setSubscription(token, true)).ok) setOff(false); })}>
        {pending && <Loader2 size={16} className="animate-spin" />}Oops, keep me on the list
      </Button>
    </div>
  ) : (
    <Button size="lg" className="w-full" disabled={pending} onClick={() => start(async () => { if ((await setSubscription(token, false)).ok) setOff(true); })}>
      {pending && <Loader2 size={16} className="animate-spin" />}Unsubscribe from {gymName} emails
    </Button>
  );
}
