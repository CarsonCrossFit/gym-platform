"use client";
import { useTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { coverSub } from "@/app/admin/schedule/actions";

export function CoverButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  return (
    <div className="text-right">
      <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await coverSub(id); if (r.error) setErr(r.error); router.refresh(); })}>I&apos;ll take it</Button>
      {err && <p className="text-xs text-red-600 mt-1">{err}</p>}
    </div>
  );
}
