"use client";
import { useEffect, useState } from "react";
import { Eye, AlertTriangle } from "lucide-react";
import { Button, Card } from "@/components/ui";

/** Friendly page when a screen or a save fails. In a support visit it explains that saving is switched off. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [mode, setMode] = useState<"error" | "support" | "paused">("error");
  useEffect(() => {
    // the banners are in the layout, outside this boundary, so they are still on the page
    const m = document.querySelector('[data-testid="support-banner"]') || /support mode/i.test(error.message) ? "support"
      : document.querySelector('[data-paused="1"]') || /account is paused/i.test(error.message) ? "paused" : "error";
    queueMicrotask(() => setMode(m));
  }, [error]);
  const look = mode !== "error";
  return (
    <Card className="p-8 max-w-xl mx-auto mt-6 text-center" data-testid={mode === "support" ? "support-readonly" : mode === "paused" ? "paused-readonly" : "admin-error"}>
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-strong">{look ? <Eye size={22} /> : <AlertTriangle size={22} />}</div>
      <h2 className="text-lg font-bold">{mode === "support" ? "Support view is look-only" : mode === "paused" ? "Changes are switched off for now" : "Something went wrong"}</h2>
      <p className="text-sm text-muted mt-1">
        {mode === "support" ? "Nothing was changed. Ask the gym's owner to make this change, or leave support view."
          : mode === "paused" ? "Nothing was changed. The gym software account is paused until billing is fixed (Settings > Plan & billing). Members can still book and pay."
          : "That didn't work. Try again; if it keeps happening, the owner has been emailed the details."}
      </p>
      <Button className="mt-4" variant="outline" onClick={() => reset()}>{look ? "Back" : "Try again"}</Button>
      {error.digest && !look && <p className="text-xs text-muted mt-3">Reference: {error.digest}</p>}
    </Card>
  );
}
