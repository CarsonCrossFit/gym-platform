"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Field } from "@/components/ui";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { Loader2 } from "lucide-react";
import { addDomain, checkDomain, removeDomain } from "./actions";

export function AddDomain() {
  const router = useRouter();
  const [v, setV] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setErr(null); start(async () => { const r = await addDomain(v); if (r.error) setErr(r.error); else { toast(r.ok!); setV(""); router.refresh(); } }); }}>
      <Field label="Domain you own">
        <Input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} value={v} onChange={(e) => setV(e.target.value)} placeholder="app.yourgym.com" autoComplete="off" />
      </Field>
      {err && <p role="alert" className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-700">{err}</p>}
      <p className="text-xs text-muted">Tip: use a sub-address like <b>app.</b> or <b>members.</b> so your main website isn&apos;t affected.</p>
      <Button type="submit" disabled={pending || !v.trim()}>{pending && <Loader2 size={16} className="animate-spin" />}Add domain</Button>
    </form>
  );
}

export function DomainButtons({ id, domain, canCheck }: { id: string; domain: string; canCheck: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string; ok?: string }>) => start(async () => { const r = await fn(); toast(r.error ?? r.ok ?? "", { tone: r.error ? "error" : "ok" }); router.refresh(); });
  return (
    <div className="flex flex-wrap gap-2">
      {canCheck && <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => checkDomain(id))}>{pending && <Loader2 size={14} className="animate-spin" />}Check now</Button>}
      <Button variant="ghost" size="sm" disabled={pending} onClick={async () => {
        if (await ask({ title: `Remove ${domain}?`, body: "That address will stop opening your gym. You can add it again later.", confirm: "Remove", danger: true })) run(() => removeDomain(id));
      }}>Remove</Button>
    </div>
  );
}
