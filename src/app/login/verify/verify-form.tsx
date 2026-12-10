"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Field } from "@/components/ui";
import { Loader2 } from "lucide-react";

type Factor = { id: string; friendly_name?: string | null };

export function VerifyForm({ next }: { next: string }) {
  const router = useRouter();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sent = useRef("");

  useEffect(() => {
    supabaseBrowser().auth.mfa.listFactors().then(({ data }) => {
      const f = (data?.totp ?? []).filter((x) => x.status === "verified");
      setFactors(f); setPick(f[0]?.id ?? null);
    });
  }, []);

  async function check(c: string) {
    if (!pick || c.length !== 6 || busy || sent.current === c) return;
    sent.current = c;
    setBusy(true); setErr(null);
    const { error } = await supabaseBrowser().auth.mfa.challengeAndVerify({ factorId: pick, code: c });
    if (error) {
      setBusy(false);
      setErr(/invalid|expired/i.test(error.message) ? "That code didn't work. Codes change every 30 seconds, so type the one showing now." : error.message);
      setCode(""); sent.current = "";
      return;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); check(code); }} className="space-y-4">
      {factors.length > 1 && (
        <Field label="Which phone?">
          <select value={pick ?? ""} onChange={(e) => setPick(e.target.value)} className="h-12 w-full rounded-lg border border-line bg-surface px-3 text-base">
            {factors.map((f) => <option key={f.id} value={f.id}>{f.friendly_name || "Authenticator app"}</option>)}
          </select>
        </Field>
      )}
      <Field label="6-digit code">
        <input value={code} autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} aria-label="6-digit code"
          onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); if (v.length === 6) check(v); }}
          className="h-14 w-full rounded-lg border border-line bg-surface px-3 text-center text-2xl font-semibold tracking-[0.4em] tabular-nums outline-none focus:border-brand focus:ring-2 focus:ring-brand/20" />
      </Field>
      {err && <p role="alert" className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-700">{err}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy || code.length !== 6 || !pick}>
        {busy && <Loader2 className="animate-spin" size={18} />}Continue
      </Button>
      <details className="text-sm text-muted">
        <summary className="cursor-pointer font-medium min-h-11 flex items-center">Lost your phone?</summary>
        <p className="mt-1">Ask your gym&apos;s owner to reset two-step sign-in for you on your staff page. Gym owners can ask the software&apos;s support team. Then sign in with just your password and set it up again.</p>
      </details>
      <button type="button" onClick={async () => { await supabaseBrowser().auth.signOut(); router.replace("/login"); }} className="text-sm font-medium text-muted min-h-11">Sign out</button>
    </form>
  );
}
