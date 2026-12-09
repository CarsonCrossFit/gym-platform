"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Input, Field } from "@/components/ui";

export default function SetPassword() {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="min-h-dvh grid place-items-center p-6">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (pw.length < 8) return setErr("Use at least 8 characters.");
          setBusy(true);
          const { error } = await supabaseBrowser().auth.updateUser({ password: pw });
          setBusy(false);
          if (error) return setErr(error.message);
          router.replace("/");
          router.refresh();
        }}
      >
        <h1 className="text-2xl font-bold">Create your password</h1>
        <p className="text-muted">You&apos;ll use this with your email to sign in next time.</p>
        <Field label="New password" hint="At least 8 characters">
          <Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <Button size="lg" className="w-full" disabled={busy}>Save and continue</Button>
      </form>
    </div>
  );
}
