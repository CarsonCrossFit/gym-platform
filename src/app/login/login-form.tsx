"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Input, Field } from "@/components/ui";
import { Mail, KeyRound, Loader2 } from "lucide-react";

export function LoginForm({ next, error }: { next?: string; error?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"password" | "link">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(error ? { tone: "error", text: error } : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const supabase = supabaseBrowser();
    if (mode === "password") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setMsg({ tone: "error", text: error.message === "Invalid login credentials" ? "That email and password don't match. Try again or use a sign-in link." : error.message });
        setBusy(false);
        return;
      }
      router.replace(next || "/");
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
          <button type="button" key={m} onClick={() => setMode(m)} className={`h-9 rounded-lg inline-flex items-center justify-center gap-1.5 transition ${mode === m ? "bg-white shadow-sm" : "text-muted"}`}>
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
      {msg && <p className={`text-sm rounded-lg px-3 py-2 ${msg.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{msg.text}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" size={18} />}
        {mode === "password" ? "Sign in" : "Send sign-in link"}
      </Button>
    </form>
  );
}
