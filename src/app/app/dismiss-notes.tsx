"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead } from "@/lib/booking-actions";

export function DismissNotes() {
  const [pending, start] = useTransition();
  const router = useRouter();
  return <button disabled={pending} onClick={() => start(async () => { await markNotificationsRead(); router.refresh(); })} className="text-xs font-medium text-emerald-800 underline">Got it</button>;
}
