"use client";
import { SMS_HINT } from "@/components/sms-consent";
import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { Field, Input, Toggle, Button, Avatar } from "@/components/ui";
import { SubmitButton, Result, FormActions } from "@/components/form-bits";
import { saveMyProfile, saveCommunity, setMyPhoto, removeMyPhoto } from "./actions";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Person } from "@/lib/types";

export function ProfileForm({ person: p }: { person: Person }) {
  const [state, action] = useActionState(saveMyProfile.bind(null, p.id), null);
  return (
    <form action={action} className="space-y-3">
      <Field label="Name"><Input value={`${p.first_name} ${p.last_name}`} disabled /></Field>
      <Field label="Goes by"><Input name="preferred_name" defaultValue={p.preferred_name ?? ""} /></Field>
      <Field label="Mobile"><Input name="phone" type="tel" autoComplete="tel" defaultValue={p.phone ?? ""} /></Field>
      <Field label="Email" hint="Ask the front desk to change your login email."><Input type="email" value={p.email ?? ""} disabled /></Field>
      <Field label="Emergency contact"><Input name="emergency_name" defaultValue={p.emergency_name ?? ""} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Their phone"><Input name="emergency_phone" type="tel" defaultValue={p.emergency_phone ?? ""} /></Field>
        <Field label="Relationship"><Input name="emergency_relation" defaultValue={p.emergency_relation ?? ""} /></Field>
      </div>
      <Field label="Street address"><Input name="address_line1" defaultValue={p.address_line1 ?? ""} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="City" className="col-span-1"><Input name="city" defaultValue={p.city ?? ""} /></Field>
        <Field label="State"><Input name="state" defaultValue={p.state ?? ""} /></Field>
        <Field label="ZIP"><Input name="postal_code" defaultValue={p.postal_code ?? ""} /></Field>
      </div>
      <Toggle name="email_opt_in" defaultChecked={p.email_opt_in} label="Email me gym news and offers" />
      <Toggle name="sms_opt_in" defaultChecked={p.sms_opt_in} label="Text me reminders and updates" hint={SMS_HINT} />
      <FormActions state={state}><SubmitButton>Save</SubmitButton></FormActions>
    </form>
  );
}

export function SignOut() {
  const router = useRouter();
  return <Button variant="outline" size="lg" className="w-full" onClick={async () => { await supabaseBrowser().auth.signOut(); router.replace("/login"); }}>Sign out</Button>;
}

/** Turns any photo (phone camera, library) into a small centered square JPEG, so it uploads fast and looks right in a circle. */
async function squareJpeg(file: File, size = 360): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    if (!s) throw new Error("empty");
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    if (!g) throw new Error("no canvas");
    g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
    g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}

/** Me tab header: your photo (tap to add or change it) and your name. */
export function PhotoPicker({ personId, name, src }: { personId: string; name: string; src: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<string | null>(src);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setBusy(true);
    try {
      const data = await squareJpeg(f);
      setShown(data);
      const r = await setMyPhoto(personId, data);
      if (r.error) { setErr(r.error); setShown(src); } else router.refresh();
    } catch { setErr("That photo didn't open. Try a different one."); }
    setBusy(false);
    if (input.current) input.current.value = "";
  };
  const remove = async () => {
    setErr(null); setBusy(true);
    const r = await removeMyPhoto(personId);
    if (r.error) setErr(r.error); else { setShown(null); router.refresh(); }
    setBusy(false);
  };
  return (
    <div className="flex items-center gap-4" data-testid="me-photo">
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="relative shrink-0 rounded-full active:scale-95 transition" aria-label={shown ? "Change your photo" : "Add your photo"} data-testid="photo-button">
        <Avatar name={name} src={shown} size={72} />
        <span className="absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full bg-ink text-white ring-2 ring-bg">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} data-testid="photo-input" />
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Me</h1>
        <p className="text-sm text-muted truncate">{name}</p>
        <p className="text-sm">
          <button type="button" onClick={() => input.current?.click()} disabled={busy} className="font-medium text-brand-strong">{shown ? "Change photo" : "Add a photo"}</button>
          {shown && <> <span className="text-muted">·</span> <button type="button" onClick={() => void remove()} disabled={busy} className="text-muted" data-testid="photo-remove">Remove</button></>}
        </p>
        {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
      </div>
    </div>
  );
}

export function CommunityForm({ personId, shoutouts, rosterPhoto, hasPhoto }: { personId: string; shoutouts: boolean; rosterPhoto: boolean; hasPhoto?: boolean }) {
  const [state, action] = useActionState(saveCommunity.bind(null, personId), null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="community" value="1" />
      <Toggle name="shoutouts_opt_in" defaultChecked={shoutouts} label="Celebrate me" hint="Show my birthday and class milestones (like my 100th class) on the gym's home screen." />
      <Toggle name="roster_photo" defaultChecked={rosterPhoto} label="Show my photo on class lists" hint={hasPhoto ? "Coaches always see it; this is for the leaderboard and class lists." : "Add your photo by tapping the circle at the top of this page. Coaches always see it; this is for the leaderboard and class lists."} />
      <Result state={state} />
      <SubmitButton variant="secondary">Save</SubmitButton>
    </form>
  );
}

export function BirthdayForm({ personId, name }: { personId: string; name: string | null }) {
  const [state, action] = useActionState(saveCommunity.bind(null, personId), null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="flex-1 min-w-40 text-sm"><span className="block font-medium mb-1">{name ? `${name}'s birthday` : "Your birthday"}</span><Input type="date" name="birthday" required /></label>
      <SubmitButton variant="secondary">Add</SubmitButton>
      <div className="w-full"><Result state={state} /></div>
    </form>
  );
}
