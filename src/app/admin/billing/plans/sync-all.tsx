"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { Loader2, RefreshCw } from "lucide-react";
import { syncAllPlans } from "../actions";

export function SyncAllButton({ count }: { count: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      {msg && <span className="text-xs text-muted">{msg}</span>}
      <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await syncAllPlans(); setMsg(r.error ?? r.ok ?? null); })}>
        {pending ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}Add {count} to Stripe
      </Button>
    </div>
  );
}
