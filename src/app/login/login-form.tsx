"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Input, Field } from "@/components/ui";
import { Mail, KeyRound, Loader2 } from "lucide-react";

export function LoginForm({ next, error }: { next?: string; error?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"password" | "link" | "reset">("password");
  const google = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "1";

  async function withGoogle() {
    setBusy(true);
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next || "/")}` },
    });
    if (error) { setBusy(false); setMsg({ tone: "error", text: "Google sign-in isn't available right now. Use your email instead." }); }
  }
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(error ? { tone: "error", text: error } : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const supabase = supabaseBrowser();
    if (mode === "reset") {
      await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?type=recovery` });
      setBusy(false);
      setMsg({ tone: "ok", text: "If that email has an account, a reset link is on its way." });
      return;
    }
    if (mode === "password") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setMsg({ tone: "error", text: error.message === "Invalid login credentials" ? "That email and password don't match. Try again or use a sign-in link." : error.message });
        setBusy(false);
        return;
      }
      // two-step sign-in on: the code comes next
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") router.replace(`/login/verify?next=${encodeURIComponent(next || "/")}`);
      else router.replace(next || "/");
      router.refresh();
    } else {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next || "/")}` },
      });
      setBusy(false);
      setMsg(error ? { tone: "error", text: "We couldn't find an account for that email. Ask the gym to invite you." } : { tone: "ok", text: "Check your email for a sign-in link." });
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 text-sm font-medium">
        {(["password", "link"] as const).map((m) => (
          <button type="button" key={m} onClick={() => { setMode(m); setMsg(null); }} className={`h-9 rounded-lg inline-flex items-center justify-center gap-1.5 transition ${mode === m || (m === "password" && mode === "reset") ? "bg-white " : "text-muted"}`}>
            {m === "password" ? <KeyRound size={15} /> : <Mail size={15} />}
            {m === "password" ? "Password" : "Email me a link"}
          </button>
        ))}
      </div>
      <Field label="Email">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      </Field>
      {mode === "password" && (
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      )}
      {mode === "password" && (
        <button type="button" onClick={() => { setMode("reset"); setMsg(null); }} className="text-sm font-medium text-muted hover:text-ink -mt-2">Forgot password?</button>
      )}
      {mode === "reset" && <p className="text-sm text-muted -mt-1">We&apos;ll email you a link to set a new password.</p>}
      {msg && <p className={`text-sm rounded-lg px-3 py-2 ${msg.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{msg.text}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" size={18} />}
        {mode === "password" ? "Sign in" : mode === "reset" ? "Email me a reset link" : "Send sign-in link"}
      </Button>
      {mode === "reset" && (
        <Button type="button" variant="ghost" className="w-full" onClick={() => { setMode("password"); setMsg(null); }}>Back to sign in</Button>
      )}
      {google && mode !== "reset" && (
        <>
          <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={withGoogle} disabled={busy}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
            Continue with Google
          </Button>
        </>
      )}
    </form>
  );
}
