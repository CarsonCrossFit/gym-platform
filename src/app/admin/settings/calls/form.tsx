"use client";
import { useActionState, useState } from "react";
import { Phone } from "lucide-react";
import { Card, CardHeader, Input, Select, Textarea, Toggle, Button } from "@/components/ui";
import { SubmitButton, FormActions } from "@/components/form-bits";
import { saveCallSettings, testCall } from "@/lib/call-actions";
import { callRules, RING_CHOICES } from "@/lib/call-rules";

type Staff = { userId: string; name: string; role: string; me: boolean; phone: string; ring: boolean };

export function CallSettingsForm({ rules, staff, number, connected, gymName }: { rules: Record<string, unknown>; staff: Staff[]; number: string | null; connected: boolean; gymName: string }) {
  const r = callRules(rules);
  const [state, action] = useActionState(saveCallSettings, null);
  const [test, setTest] = useState<{ ok?: string; error?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const mine = staff.find((s) => s.me);
  const runTest = async () => {
    const input = document.querySelector<HTMLInputElement>(`input[name="phone_${mine?.userId}"]`);
    setTesting(true); setTest(null);
    setTest(await testCall(input?.value ?? "").catch(() => ({ error: "Couldn't start the test." })));
    setTesting(false);
  };
  return (
    <form action={action} className="space-y-6" data-testid="call-settings">
      <div className="space-y-6 2xl:grid 2xl:grid-cols-2 2xl:items-start 2xl:gap-6 2xl:space-y-0">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Phone calls" subtitle={number ? `Calls go through the gym number ${number}, the same one you text from.` : "Calls go through the same Twilio number you text from."} />
            <div className="px-5 pb-5 space-y-3">
              <Toggle name="calls_on" defaultChecked={r.on} label="Take calls in the app"
                hint="Call buttons ring your phone first, then the member, and they see the gym's number. Incoming calls ring the staff below. Missed calls and voicemails land in Messages." />
              <p className="text-xs text-muted">Twilio bills the gym&apos;s own account: about 1 cent a minute for calls, and 5 cents a minute to write out voicemails.</p>
            </div>
          </Card>
          <Card>
            <CardHeader title="Who rings for incoming calls" subtitle="Everyone ticked rings at once. Whoever picks up hears who's calling and presses 1 to take it, so a personal voicemail never grabs the call." />
            <ul className="divide-y divide-line">
              {staff.map((s) => (
                <li key={s.userId} className="px-5 py-3 flex flex-wrap items-center gap-3" data-staff-row={s.userId}>
                  <div className="min-w-[140px] flex-1">
                    <p className="text-sm font-medium">{s.name}{s.me ? " (you)" : ""}</p>
                    <p className="text-xs text-muted">{s.role}</p>
                  </div>
                  <Input type="tel" name={`phone_${s.userId}`} defaultValue={s.phone} placeholder="Cell number" aria-label={`${s.name}'s phone`} className="w-44" />
                  <label className="inline-flex items-center gap-2 text-sm min-h-11">
                    <input type="checkbox" name={`ring_${s.userId}`} defaultChecked={s.ring} className="size-5 accent-[var(--brand)]" />Rings
                  </label>
                </li>
              ))}
            </ul>
            <div className="px-5 py-4 border-t border-line grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-sm font-medium mb-1.5">Also ring (optional)</span>
                <Input type="tel" name="calls_forward" defaultValue={r.forward} placeholder="Front desk phone" />
              </label>
              <label className="block">
                <span className="block text-sm font-medium mb-1.5">Ring for</span>
                <Select name="calls_ring_seconds" defaultValue={String(r.ringSeconds)}>
                  {RING_CHOICES.map((s) => <option key={s} value={s}>{s} seconds (about {Math.round(s / 5)} rings)</option>)}
                </Select>
              </label>
            </div>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="When nobody answers" subtitle="The caller hears your greeting and can leave a voicemail. It shows up in Messages, written out, with a play button." />
            <div className="px-5 pb-5 space-y-4">
              <label className="block">
                <span className="block text-sm font-medium mb-1.5">Voicemail greeting</span>
                <Textarea name="calls_greeting" rows={3} defaultValue={r.greeting} maxLength={600} />
                <span className="block mt-1 text-xs text-muted">{"{gym_name}"} becomes {gymName}.</span>
              </label>
              <Toggle name="calls_text_back" defaultChecked={r.textBack} label="Text people we miss" hint="One text right after a missed call or voicemail (not more than once in 12 hours). New numbers become leads." />
              <label className="block">
                <span className="block text-sm font-medium mb-1.5">The text</span>
                <Textarea name="calls_text_back_body" rows={3} defaultValue={r.textBackBody} maxLength={320} />
              </label>
            </div>
          </Card>
          <Card>
            <CardHeader title="Recording" />
            <div className="px-5 pb-5 space-y-2">
              <Toggle name="calls_record" defaultChecked={r.record} label="Record answered calls"
                hint={`Everyone hears "This call may be recorded" first. California requires everyone on a call to know.`} />
            </div>
          </Card>
          {connected && mine && (
            <Card>
              <CardHeader title="Try it" subtitle="We call your phone (the number in your row above) from the gym number and play a short message." />
              <div className="px-5 pb-5 flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" onClick={runTest} busy={testing ? "Calling…" : undefined} data-testid="call-test"><Phone size={16} />Call my phone</Button>
                {test && <p role="status" className={test.error ? "text-sm text-red-700" : "text-sm text-emerald-700"}>{test.error ?? test.ok}</p>}
              </div>
            </Card>
          )}
        </div>
      </div>
      <FormActions state={state}><SubmitButton>Save phone calls</SubmitButton></FormActions>
    </form>
  );
}
