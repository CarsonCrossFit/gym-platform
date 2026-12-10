"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { resetTwoStep } from "@/app/account/security/actions";

/** For a lost phone: clears someone's two-step sign-in so they can sign in with their password and set it up again. */
export function ResetTwoStepButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={async () => {
      if (!(await ask({ title: `Reset ${name}'s two-step sign-in?`, body: "Only do this if they lost their phone and you've checked it's really them. They'll sign in with just their password, then set it up again.", confirm: "Reset", danger: true }))) return;
      start(async () => { const r = await resetTwoStep(userId); toast(r.error ?? r.ok ?? "", { tone: r.error ? "error" : "ok" }); router.refresh(); });
    }}>Reset (lost phone)</Button>
  );
}
