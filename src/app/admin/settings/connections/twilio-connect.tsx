"use client";
import { askText } from "@/components/confirm";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { connectTwilioAction, disconnectTwilioAction } from "./actions";

type R = { ok?: string; error?: string } | null;

/** A gym connects its own Twilio account: the app checks it, points incoming texts here, and keeps the token encrypted. */
export function TwilioConnect({ connected, label, owner }: { connected: boolean; label: string | null; owner: boolean }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<R>(null);
  const router = useRouter();
  if (!owner) return <p>Only the gym owner can connect or change texting.</p>;
  if (connected)
    return (
      <div className="space-y-2" data-testid="twilio-connect" data-state="connected">
        <p>Texts go from <b className="text-ink">{label ?? "your Twilio account"}</b>. Replies come straight into Messages.</p>
        <Button type="button" variant="outline" size="sm" disabled={pending} data-testid="twilio-disconnect"
          onClick={async () => { if (await askText("Disconnect texting? Texts are saved as \"not sent\" until you connect again.", "Disconnect texting", true)) start(async () => { setState(await disconnectTwilioAction()); router.refresh(); }); }}>
          {pending && <Loader2 size={14} className="animate-spin" />}Disconnect
        </Button>
        <Result state={state} />
      </div>
    );
  return (
    <form className="space-y-3" data-testid="twilio-connect" data-state="none"
      onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => { const r = await connectTwilioAction(fd); setState(r); if (r?.ok) router.refresh(); }); }}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Account SID" hint="Twilio Console home, starts with AC"><Input name="sid" autoComplete="off" required placeholder="AC…" /></Field>
        <Field label="Auth Token" hint="Kept encrypted; never shown again"><Input name="token" type="password" autoComplete="new-password" required /></Field>
      </div>
      <Field label="Your texting number, or Messaging Service SID" hint="Like 310-555-0100, or MG… if you set up a Messaging Service">
        <Input name="sender" autoComplete="off" required />
      </Field>
      <Button type="submit" disabled={pending} data-testid="twilio-save">{pending && <Loader2 size={14} className="animate-spin" />}Connect texting</Button>
      <Result state={state} />
    </form>
  );
}
