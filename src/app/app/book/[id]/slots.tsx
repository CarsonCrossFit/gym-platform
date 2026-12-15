"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui";
import { bookAppointment, type BookResult } from "@/lib/booking-actions";
import { fmtTime, fmtDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { PartyPopper } from "lucide-react";

type Slot = { starts_at: string; available: boolean; reason: string | null };

export function SlotPicker({ resourceId, personId, name, tz, slots, doneText = "Booked! It's on your list under Appointments." }: { resourceId: string; personId: string; name: string; tz: string; slots: Slot[]; doneText?: string }) {
  const router = useRouter();
  const [pick, setPick] = useState<Slot | null>(null);
  const [res, setRes] = useState<BookResult | null>(null);
  const [pending, start] = useTransition();
  const shown = slots.filter((s) => s.reason !== "past");
  if (!shown.length) return <div className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-muted">No open times this day. Try another day.</div>;
  return (
    <>
      {res?.ok && <div role="status" className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900 flex gap-2"><PartyPopper size={18} />{doneText}</div>}
      <div className="grid grid-cols-3 gap-2">
        {shown.map((s) => (
          <button key={s.starts_at} disabled={!s.available} onClick={() => { setRes(null); setPick(s); }}
            className={cn("h-12 rounded-lg border text-sm font-semibold tabular-nums", s.available ? "border-line bg-surface active:scale-95 transition" : "border-transparent bg-zinc-100 text-zinc-400 line-through")}>
            {fmtTime(s.starts_at, tz)}
          </button>
        ))}
      </div>
      <Sheet open={!!pick} onClose={() => setPick(null)} title={name}>
        {pick && <>
          <p className="text-base">{fmtDay(pick.starts_at, tz)} at <b>{fmtTime(pick.starts_at, tz)}</b></p>
          {res && !res.ok && <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-950">{res.message}{res.fix_href && <> <Link href={res.fix_href} className="underline font-semibold">{res.fix_label}</Link></>}</div>}
          <Button size="lg" className="w-full mt-4" disabled={pending} onClick={() => start(async () => {
            const r = await bookAppointment(resourceId, personId, pick.starts_at);
            setRes(r);
            if (r.ok) { setPick(null); router.refresh(); }
          })}>Book it</Button>
        </>}
      </Sheet>
    </>
  );
}
