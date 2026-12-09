"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { Loader2, MessageSquareText } from "lucide-react";
import { sendTestText } from "./actions";

export function TestTextButton({ disabled }: { disabled: boolean }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  return (
    <div className="space-y-2">
      <Button variant="outline" disabled={disabled || pending} onClick={() => start(async () => setRes(await sendTestText()))}>
        {pending ? <Loader2 size={16} className="animate-spin" /> : <MessageSquareText size={16} />}Send me a test text
      </Button>
      <Result state={res} />
    </div>
  );
}
