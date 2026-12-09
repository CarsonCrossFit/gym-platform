"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { Loader2, Send } from "lucide-react";
import { sendTestEmail } from "./actions";

export function TestEmailButton({ disabled }: { disabled: boolean }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  return (
    <div className="space-y-2">
      <Button variant="outline" disabled={disabled || pending} onClick={() => start(async () => setRes(await sendTestEmail()))}>
        {pending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Send me a test email
      </Button>
      <Result state={res} />
    </div>
  );
}
