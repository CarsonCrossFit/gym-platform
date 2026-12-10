"use client";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Toggle, Button } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { saveMyProfile, saveCommunity } from "./actions";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Person } from "@/lib/types";

export function ProfileForm({ person: p }: { person: Person }) {
  const [state, action] = useActionState(saveMyProfile.bind(null, p.id), null);
  return (
    <form action={action} className="space-y-3">
      <Field label="Name"><Input value={`${p.first_name} ${p.last_name}`} disabled /></Field>
      <Field label="Goes by"><Input name="preferred_name" defaultValue={p.preferred_name ?? ""} /></Field>
      <Field label="Mobile"><Input name="phone" type="tel" autoComplete="tel" defaultValue={p.phone ?? ""} /></Field>
      <Field label="Email" hint="Ask the front desk to change your login email."><Input value={p.email ?? ""} disabled /></Field>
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
      <Toggle name="sms_opt_in" defaultChecked={p.sms_opt_in} label="Text me reminders and updates" hint="Reply STOP anytime to opt out." />
      <div className="flex items-center gap-3 pt-1"><SubmitButton>Save</SubmitButton><Result state={state} /></div>
    </form>
  );
}

export function SignOut() {
  const router = useRouter();
  return <Button variant="outline" size="lg" className="w-full" onClick={async () => { await supabaseBrowser().auth.signOut(); router.replace("/login"); }}>Sign out</Button>;
}

export function CommunityForm({ personId, shoutouts, rosterPhoto }: { personId: string; shoutouts: boolean; rosterPhoto: boolean }) {
  const [state, action] = useActionState(saveCommunity.bind(null, personId), null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="community" value="1" />
      <Toggle name="shoutouts_opt_in" defaultChecked={shoutouts} label="Celebrate me" hint="Show my birthday and class milestones (like my 100th class) on the gym's home screen." />
      <Toggle name="roster_photo" defaultChecked={rosterPhoto} label="Show my photo on class lists" hint="Coaches always see it; this is for the leaderboard and class lists." />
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
