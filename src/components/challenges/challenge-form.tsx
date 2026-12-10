"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Textarea, Toggle, Button, Select } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { saveChallenge, setChallengeVisible, deleteChallenge, addBonus } from "@/lib/community-actions";
import type { Challenge } from "@/lib/challenges";
import { Eye, EyeOff, Trash2, Loader2 } from "lucide-react";

export function ChallengeForm({ c, today, back }: { c?: Challenge | null; today: string; back: string }) {
  const [state, action, pending] = useActionState(saveChallenge, null);
  const [, startSubmit] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => { if (state?.ok) { if (c) router.push(back); else form.current?.reset(); } }, [state, c, back, router]);
  const in30 = new Date(`${today}T12:00:00Z`); in30.setUTCDate(in30.getUTCDate() + 27);
  return (
    <form ref={form} key={c?.id ?? "new"} className="space-y-3" data-testid="challenge-form"
      onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startSubmit(() => action(fd)); }}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <Field label="Name"><Input aria-label="Challenge name" name="name" defaultValue={c?.name} maxLength={80} placeholder="Holiday hustle" required /></Field>
      <Field label="What it's about (optional)"><Textarea aria-label="Challenge details" name="description" defaultValue={c?.description} rows={2} className="py-2" placeholder="Most classes between now and New Year wins a free shirt." /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="First day"><Input aria-label="First day" type="date" name="starts_on" defaultValue={c?.starts_on ?? today} required /></Field>
        <Field label="Last day"><Input aria-label="Last day" type="date" name="ends_on" defaultValue={c?.ends_on ?? in30.toISOString().slice(0, 10)} required /></Field>
      </div>
      <div className="grid gap-3 grid-cols-3">
        <Field label="Points per class"><Input aria-label="Points per class" name="pts_checkin" inputMode="numeric" defaultValue={c?.pts_checkin ?? 1} /></Field>
        <Field label="Per score logged"><Input aria-label="Points per score" name="pts_score" inputMode="numeric" defaultValue={c?.pts_score ?? 1} /></Field>
        <Field label="Per PR"><Input aria-label="Points per PR" name="pts_pr" inputMode="numeric" defaultValue={c?.pts_pr ?? 2} /></Field>
      </div>
      <Toggle name="everyone" defaultChecked={c?.everyone ?? false} label="Everyone is in automatically" hint="Off: members tap Join in the app." />
      <Toggle name="show_tv" defaultChecked={c?.show_tv ?? true} label="Show the top 5 on the gym TV" />
      <Result state={state} />
      <div className="flex gap-2">
        <Button disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}{c ? "Save changes" : "Create challenge"}</Button>
        {c && <Button type="button" variant="ghost" onClick={() => router.push(back)}>Cancel</Button>}
      </div>
    </form>
  );
}

export function ChallengeRowActions({ id, visible }: { id: string; visible: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-1">
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await setChallengeVisible(id, !visible); setErr(r.error ?? null); })}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}{visible ? "Hide" : "Show"}</Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} aria-label="Delete challenge" onClick={() => start(async () => { const r = await deleteChallenge(id); setErr(r.error ?? null); })}><Trash2 size={16} /></Button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}

export function BonusForm({ challengeId, people }: { challengeId: string; people: { id: string; name: string }[] }) {
  const [who, setWho] = useState("");
  const [pts, setPts] = useState("5");
  const [why, setWhy] = useState("");
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2" data-testid="bonus-form">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Member" className="flex-1 min-w-40">
          <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Bonus member"><option value="">Pick a member</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        </Field>
        <Field label="Points" className="w-20"><Input value={pts} onChange={(e) => setPts(e.target.value)} inputMode="numeric" aria-label="Bonus points" /></Field>
        <Field label="Why (optional)" className="flex-1 min-w-40"><Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Brought a friend" aria-label="Bonus reason" /></Field>
        <Button type="button" variant="outline" disabled={pending || !who} onClick={() => start(async () => setState(await addBonus(challengeId, who, Number(pts), why)))}>Add points</Button>
      </div>
      {state && (state.error ? <p className="text-sm text-red-600">{state.error}</p> : <p className="text-sm text-emerald-700">{state.ok}</p>)}
    </div>
  );
}
