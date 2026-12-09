"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { loadSample, wipeSample } from "../actions";
import { Loader2 } from "lucide-react";

export function SampleButtons({ hasSample }: { hasSample: boolean }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-3">
      {hasSample ? (
        confirm ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-3">
            <p className="text-sm text-red-900 font-medium">Delete all sample people, families, visits, waivers and notes? This can&apos;t be undone (you can load fresh sample data again).</p>
            <div className="flex gap-2">
              <Button variant="danger" disabled={pending} onClick={() => start(async () => { setRes(await wipeSample()); setConfirm(false); })}>{pending && <Loader2 size={16} className="animate-spin" />}Yes, wipe sample data</Button>
              <Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button>
            </div>
          </div>
        ) : <Button variant="danger" onClick={() => setConfirm(true)}>Wipe sample data</Button>
      ) : (
        <Button variant="outline" disabled={pending} onClick={() => start(async () => setRes(await loadSample()))}>{pending && <Loader2 size={16} className="animate-spin" />}Load sample data</Button>
      )}
      <Result state={res} />
    </div>
  );
}
