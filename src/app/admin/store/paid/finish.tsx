"use client";
import { useEffect, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { finishCardCheckout, cancelOrder } from "../actions";
import { Loader2 } from "lucide-react";

/** Back from Stripe Checkout: finish (or cancel) the order once, then offer a way back to the till. */
export function FinishCheckout({ order, session, cancelled }: { order: string; session: string; cancelled: boolean }) {
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current || !order) return;
    once.current = true;
    (cancelled ? cancelOrder(order, false, "card checkout cancelled") : finishCardCheckout(order, session))
      .then((r) => setState(cancelled && r.ok ? { ok: "Card payment cancelled. Nothing was charged and the stock is back." } : r))
      .catch(() => setState({ error: "Couldn't confirm the card payment. Check the Orders tab." }));
  }, [order, session, cancelled]);
  return (
    <div className="space-y-4">
      {!state ? <p className="flex items-center gap-2 text-muted"><Loader2 size={16} className="animate-spin" />Checking the card payment…</p> : <Result state={state} />}
      <div className="flex gap-2">
        <ButtonLink href="/admin/store">Back to the till</ButtonLink>
        <ButtonLink href="/admin/store?tab=orders" variant="outline">Orders</ButtonLink>
      </div>
    </div>
  );
}
