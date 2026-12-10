"use client";
import { askText } from "@/components/confirm";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { startStripeSignup, startStripeConnect, checkStripe, disconnectStripe } from "./actions";

type R = { ok?: string; error?: string; url?: string } | null;

export function StripeConnect({ connected, ready, via, name, due, oauth, owner }: {
  connected: boolean; ready: boolean; via: string | null; name: string | null; due: string[]; oauth: boolean; owner: boolean;
}) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [state, setState] = useState<R>(null);
  const router = useRouter();
  const run = async (key: string, fn: () => Promise<R>, confirmText?: string) => {
    if (confirmText && !(await askText(confirmText, "Disconnect Stripe", true))) return;
    setBusy(key);
    start(async () => {
      const r = await fn();
      if (r?.url) { window.location.href = r.url; return; }
      setState(r); setBusy(null); router.refresh();
    });
  };
  const spin = (k: string) => pending && busy === k ? <Loader2 size={14} className="animate-spin" /> : null;
  if (!owner) return <p>Only the gym owner can connect or change the Stripe account.</p>;

  if (!connected)
    return (
      <div className="space-y-3" data-testid="stripe-connect" data-state="none">
        <p>Member payments go straight into <b>your own</b> Stripe account and bank. Stripe charges you its normal card fees; you see every payment, payout and refund in your Stripe dashboard.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={pending} onClick={() => run("new", startStripeSignup)} data-testid="stripe-signup">{spin("new")}Set up Stripe for my gym</Button>
          {oauth && <Button type="button" variant="outline" disabled={pending} onClick={() => run("old", startStripeConnect)} data-testid="stripe-oauth">{spin("old")}I already have a Stripe account</Button>}
        </div>
        <p className="text-xs">Already use Stripe through your old gym software? Connect that same account and your members&apos; saved cards come with it.</p>
        <Result state={state} />
      </div>
    );

  return (
    <div className="space-y-3" data-testid="stripe-connect" data-state={ready ? "ready" : "pending"}>
      <p><span className="text-ink font-medium">{name || "Your Stripe account"}</span>{via === "oauth" ? " (your existing account)" : ""}. {ready ? "Taking card payments. Payouts go to the bank account you set up in Stripe." : "Stripe needs a few more details before you can take cards."}</p>
      {!ready && due.length > 0 && <ul className="list-disc pl-5" data-testid="stripe-due">{due.map((d) => <li key={d}>{d}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        {!ready && via === "onboarding" && <Button type="button" disabled={pending} onClick={() => run("cont", startStripeSignup)} data-testid="stripe-continue">{spin("cont")}Finish Stripe sign-up</Button>}
        <Button type="button" variant="outline" disabled={pending} onClick={() => run("check", checkStripe)} data-testid="stripe-check">{spin("check")}Check again</Button>
        <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg text-sm font-medium text-ink hover:bg-bg">Open Stripe <ExternalLink size={14} /></a>
        <Button type="button" variant="outline" disabled={pending} onClick={() => run("off", disconnectStripe, "Disconnect this Stripe account from the app? Members can't pay by card until you connect one again.")} data-testid="stripe-disconnect">{spin("off")}Disconnect</Button>
      </div>
      <Result state={state} />
    </div>
  );
}
