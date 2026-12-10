"use client";
import { useEffect, useState } from "react";
import { Eye, AlertTriangle } from "lucide-react";
import { Button, Card } from "@/components/ui";

/** Friendly page when a screen or a save fails. In a support visit it explains that saving is switched off. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [support, setSupport] = useState(false);
  useEffect(() => {
    // the support banner is in the layout, outside this boundary, so it is still on the page
    const on = !!document.querySelector('[data-testid="support-banner"]') || /read-only/i.test(error.message);
    queueMicrotask(() => setSupport(on));
  }, [error]);
  return (
    <Card className="p-8 max-w-xl mx-auto mt-6 text-center" data-testid={support ? "support-readonly" : "admin-error"}>
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-strong">{support ? <Eye size={22} /> : <AlertTriangle size={22} />}</div>
      <h2 className="text-lg font-bold">{support ? "Support view is look-only" : "Something went wrong"}</h2>
      <p className="text-sm text-muted mt-1">
        {support ? "Nothing was changed. Ask the gym's owner to make this change, or leave support view." : "That didn't work. Try again; if it keeps happening, the owner has been emailed the details."}
      </p>
      <Button className="mt-4" variant="outline" onClick={() => reset()}>{support ? "Back" : "Try again"}</Button>
      {error.digest && !support && <p className="text-xs text-muted mt-3">Reference: {error.digest}</p>}
    </Card>
  );
}
