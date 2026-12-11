"use client";
import { copyText } from "@/lib/copy";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Input, Field } from "@/components/ui";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { setRequireTwoStep } from "./actions";
import { Loader2, Smartphone, Check, Copy } from "lucide-react";

type Factor = { id: string; friendly_name?: string | null; status: string; created_at: string };

/** Turn two-step sign-in on (scan a QR code, type a code), add a second phone, or turn it off. */
export function TwoStep({ home, required }: { home: string; required: boolean }) {
  const router = useRouter();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [name, setName] = useState("My phone");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => supabaseBrowser().auth.mfa.listFactors().then(({ data }) => {
    setFactors(((data?.all ?? []) as Factor[]).filter((f) => f.status === "verified"));
  }), []);
  useEffect(() => { void load(); }, [load]);

  async function start() {
    setBusy(true); setErr(null);
    const sb = supabaseBrowser();
    // clear half-finished tries so the new one can use the same name
    const { data: all } = await sb.auth.mfa.listFactors();
    for (const f of (all?.all ?? []).filter((x) => x.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: f.id });
    const taken = new Set((factors ?? []).map((f) => f.friendly_name));
    const friendly = taken.has(name.trim() || "My phone") ? `${name.trim() || "My phone"} ${taken.size + 1}` : name.trim() || "My phone";
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: friendly });
    setBusy(false);
    if (error || !data) { setErr(error?.message ?? "Couldn't start. Try again."); return; }
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirm() {
    if (!setup || code.length !== 6) return;
    setBusy(true); setErr(null);
    const sb = supabaseBrowser();
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: setup.id, code });
    setBusy(false);
    if (error) { setErr("That code didn't match. Type the code showing in the app right now (it changes every 30 seconds)."); setCode(""); return; }
    setSetup(null); setCode("");
    await sb.auth.refreshSession();
    toast("Two-step sign-in is on.");
    await load();
    if (required) router.replace(home);
    router.refresh();
  }

  async function remove(f: Factor) {
    const last = (factors ?? []).length === 1;
    if (last && required) { toast("Your gym asks you to keep two-step sign-in on. Add your new phone first, then remove this one.", { tone: "error" }); return; }
    if (!(await ask({ title: `Remove ${f.friendly_name || "this phone"}?`, body: last ? "Two-step sign-in will be off. Only your password will be needed to sign in." : "You'll still be able to use your other phone.", confirm: "Remove", danger: true }))) return;
    const sb = supabaseBrowser();
    const { error } = await sb.auth.mfa.unenroll({ factorId: f.id });
    if (error) { toast(error.message, { tone: "error" }); return; }
    await sb.auth.refreshSession();
    toast(last ? "Two-step sign-in is off." : "Removed.");
    await load();
    router.refresh();
  }

  if (!factors) return <div className="h-32 animate-pulse rounded-xl bg-subtle" />;
  const on = factors.length > 0;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-surface p-4" data-testid="two-step-status">
        <p className="font-semibold">{on ? <span className="inline-flex items-center gap-2 text-emerald-800"><Check size={18} aria-hidden />On</span> : "Off"}</p>
        {on ? (
          <ul className="mt-2 divide-y divide-line">
            {factors.map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2">
                <Smartphone size={18} className="text-muted" aria-hidden />
                <span className="flex-1 min-w-0"><span className="block font-medium truncate">{f.friendly_name || "Authenticator app"}</span><span className="block text-xs text-muted">Added {new Date(f.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span></span>
                <Button variant="outline" size="sm" onClick={() => remove(f)}>Remove</Button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-sm text-muted">Recommended for anyone who can see members&apos; details or money.</p>}
      </section>

      {!setup ? (
        <section className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <h2 className="font-semibold">{on ? "Add another phone" : "Turn it on"}</h2>
          <ol className="list-decimal pl-5 text-sm text-muted space-y-1">
            <li>Install an authenticator app on your phone: Google Authenticator, Microsoft Authenticator, 1Password or Authy (all free).</li>
            <li>Tap the button below and scan the square code with that app.</li>
            <li>Type the 6-digit code the app shows.</li>
          </ol>
          <Field label="Name this phone"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></Field>
          {err && <p role="alert" className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-700">{err}</p>}
          <Button size="lg" className="w-full" onClick={start} disabled={busy}>{busy && <Loader2 className="animate-spin" size={18} />}{on ? "Add a phone" : "Set up two-step sign-in"}</Button>
          {on && <p className="text-xs text-muted">A second phone (or a tablet at home) is your backup if you lose the first one.</p>}
        </section>
      ) : (
        <section className="rounded-xl border border-brand bg-surface p-4 space-y-3" data-testid="two-step-setup">
          <h2 className="font-semibold">Scan this with your authenticator app</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code to scan with your authenticator app" width={200} height={200} className="mx-auto rounded-lg bg-white p-2" />
          <details className="text-sm">
            <summary className="cursor-pointer font-medium min-h-11 flex items-center">Setting up on this same phone? Type a key instead</summary>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 break-all rounded-lg bg-subtle px-3 py-2 text-sm" data-testid="two-step-secret">{setup.secret}</code>
              <Button variant="outline" size="sm" aria-label="Copy key" onClick={() => { copyText(setup.secret); toast("Key copied."); }}><Copy size={16} /></Button>
            </div>
          </details>
          <Field label="6-digit code from the app">
            <input value={code} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} aria-label="6-digit code from the app"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="h-14 w-full rounded-lg border border-line bg-surface px-3 text-center text-2xl font-semibold tracking-[0.4em] tabular-nums outline-none focus:border-brand focus:ring-2 focus:ring-brand/20" />
          </Field>
          {err && <p role="alert" className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-700">{err}</p>}
          <div className="flex gap-2">
            <Button variant="outline" size="lg" onClick={async () => { await supabaseBrowser().auth.mfa.unenroll({ factorId: setup.id }); setSetup(null); setErr(null); }}>Cancel</Button>
            <Button size="lg" className="flex-1" onClick={confirm} disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" size={18} />}Turn on</Button>
          </div>
        </section>
      )}
    </div>
  );
}

/** Owner only: ask every owner, manager and front desk login to use it. */
export function RequireToggle({ on }: { on: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section className="rounded-xl border border-line bg-surface p-4" data-testid="two-step-require">
      <h2 className="font-semibold">For your gym</h2>
      <label className="mt-2 flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-5 accent-[var(--brand)]" checked={on} disabled={pending}
          onChange={(e) => { const v = e.target.checked; start(async () => { const r = await setRequireTwoStep(v); toast(r.error ?? r.ok ?? "", { tone: r.error ? "error" : "ok" }); router.refresh(); }); }} />
        <span><span className="block font-medium">Ask owners, managers and front desk to use two-step sign-in</span>
          <span className="block text-sm text-muted">They&apos;ll be asked to set it up the next time they open the app. Coaches and members aren&apos;t affected.</span></span>
      </label>
    </section>
  );
}
