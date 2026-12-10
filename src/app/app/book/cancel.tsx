"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelAppointment } from "@/lib/booking-actions";

export function CancelAppointment({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return <button disabled={pending} onClick={() => start(async () => { await cancelAppointment(id); router.refresh(); })} className="h-10 px-3 rounded-lg border border-line text-sm font-medium">{pending ? "…" : "Cancel"}</button>;
}
